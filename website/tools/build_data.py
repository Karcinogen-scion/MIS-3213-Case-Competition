"""Build the data file the website reads (website/data/site-data.js).

Runs the analysis in Group101_Jefferson_Karsen.ipynb on the raw files in the repository folder,
then adds what the website needs on top of it:
  * the "Recent" view (FY25-FY26 traffic counts, crashes since July 2024) next to the City's rule,
  * each segment's traffic count for every count year and its crashes per year,
  * citywide and ward rankings for both views,
  * road lines traced along the crash locations (tools/trace_roads.py),
  * crash points for the heat map, and the ward boundaries.

Usage (from the repository folder):
    python3 website/tools/build_data.py
"""
import contextlib
import io
import json
import math
import os
import sys
import warnings

import nbformat
import pandas as pd

warnings.filterwarnings('ignore')
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(REPO, 'website', 'data', 'site-data.js')
NOTEBOOK = os.path.join(REPO, 'Group101_Jefferson_Karsen.ipynb')
sys.path.insert(0, HERE)
from trace_roads import trace_segment  # noqa: E402

COUNT_YEARS = ['FY19', 'FY21', 'FY23', 'FY25', 'FY26']
RECENT_YEARS = ['FY25', 'FY26']                 # the last two count years
RECENT_CRASHES_FROM = pd.Timestamp('2024-07-01')  # start of FY25 (Norman's fiscal year starts July 1)
CRASH_YEARS = list(range(2016, 2027))


# ---------------------------------------------------------------- 1. run the notebook's analysis
def run_notebook():
    """Run the notebook's analysis cells (not its charts, maps or file exports)."""
    nb = nbformat.read(NOTEBOOK, as_version=4)
    state = {}
    skip_markers = ['folium', 'savefig', 'ExcelWriter', 'to_csv(']
    for cell in nb.cells:
        if cell.cell_type != 'code':
            continue
        src = cell.source
        if any(m in src for m in skip_markers):
            continue
        src = (src.replace('from google.colab import drive', '').replace("drive.mount('/content/drive')", '')
               .replace('/content/drive/MyDrive/Colab Notebooks/MIS3213/Norman_Traffic_Analysis/data/', REPO + '/'))
        with contextlib.redirect_stdout(io.StringIO()):
            exec(src, state)
        plt.close('all')
    return state


# ---------------------------------------------------------------- 2. rankings
def rank_table(table, vol_col, coll_col):
    """Citywide ranks: V/C (all with a volume), collisions (all with 1+), combined (both; ties to higher V/C)."""
    t = table.copy()
    t['vc'] = (t[vol_col] / t['capacity']).round(3)
    has_vol = t[vol_col].notna()
    has_coll = t[coll_col] > 0
    t['vc_rank'] = t.loc[has_vol, 'vc'].rank(ascending=False, method='min')
    t['coll_rank'] = t.loc[has_coll, coll_col].rank(ascending=False, method='min')
    both = t[has_vol & has_coll].copy()
    both['score'] = (both['vc'].rank(ascending=False, method='min')
                     + both[coll_col].rank(ascending=False, method='min'))
    both = both.sort_values(['score', 'vc'], ascending=[True, False])
    both['comb_rank'] = range(1, len(both) + 1)
    t = t.merge(both[['segment', 'score', 'comb_rank']], on='segment', how='left')
    return t


def ward_ranks(table, vol_col, coll_col):
    """Rank inside each ward: {segment: {ward: {'vc':..,'coll':..,'comb':..}}}."""
    rows = table.explode('wards').rename(columns={'wards': 'ward'})
    rows = rows[rows['ward'].notna()]
    out = {}
    for ward, t in rows.groupby('ward'):
        r = rank_table(t.drop(columns=['vc', 'vc_rank', 'coll_rank', 'score', 'comb_rank'], errors='ignore'),
                       vol_col, coll_col)
        for _, row in r.iterrows():
            out.setdefault(row['segment'], {})[int(ward)] = {
                'vc': none_or_int(row['vc_rank']), 'coll': none_or_int(row['coll_rank']),
                'comb': none_or_int(row['comb_rank'])}
    return out


def none_or_int(v):
    return None if v is None or (isinstance(v, float) and math.isnan(v)) else int(v)


def none_or_float(v, digits=3):
    return None if v is None or (isinstance(v, float) and math.isnan(v)) else round(float(v), digits)


# ---------------------------------------------------------------- 3. build everything
def main():
    s = run_notebook()
    big_frame, segments, counted, crashes, wards = (s['big_frame'], s['segments'], s['counted'],
                                                     s['crashes'], s['wards'])
    is_north_south, find_between, EW_GRID, NS_GRID = (s['is_north_south'], s['find_between'],
                                                      s['EW_GRID'], s['NS_GRID'])

    # traffic count per segment per count year (highest station on the segment that year)
    study = big_frame[big_frame['in_study'] & (big_frame['VPD_max'] > 0) & big_frame['segment'].notna()]
    yearly = study.pivot_table(index='segment', columns='year', values='VPD_max', aggfunc='max')
    yearly = yearly.reindex(columns=COUNT_YEARS)

    # crashes per segment: all (City rule) and recent
    counted = counted.copy()
    counted['date'] = pd.to_datetime(counted['AccidentDatetime'])
    recent_crashes = counted[counted['date'] >= RECENT_CRASHES_FROM]
    coll_recent = recent_crashes.groupby('segment').size()
    per_year = counted.groupby(['segment', counted['date'].dt.year]).size().unstack(fill_value=0)

    seg = segments.copy()
    seg['vol_rule'] = seg['volume']
    seg['coll_rule'] = seg['collisions']
    seg['vol_recent'] = seg['segment'].map(yearly[RECENT_YEARS].max(axis=1))
    seg['coll_recent'] = seg['segment'].map(coll_recent).fillna(0).astype(int)

    rule = rank_table(seg, 'vol_rule', 'coll_rule').set_index('segment')
    recent = rank_table(seg, 'vol_recent', 'coll_recent').set_index('segment')
    ward_rule = ward_ranks(rule.reset_index(), 'vol_rule', 'coll_rule')
    ward_recent = ward_ranks(recent.reset_index(), 'vol_recent', 'coll_recent')

    # check: the City-rule view must reproduce the notebook's own rankings
    nb_city = s['city'].set_index('segment')['city_rank']
    assert (rule.loc[nb_city.index, 'comb_rank'] == nb_city).all(), 'citywide ranks differ from the notebook'

    features = []
    for _, r in seg.iterrows():
        name = r['segment']
        ns = bool(is_north_south(r['road']))
        low, high = find_between(r['latitude'] if ns else r['longitude'], EW_GRID if ns else NS_GRID)
        pts = list(zip(counted.loc[counted['segment'] == name, 'crash_lat'],
                       counted.loc[counted['segment'] == name, 'crash_lon']))
        path = trace_segment(ns, low, high, r['latitude'], r['longitude'], pts)

        def view(t, vol_col, coll_col, wr):
            row = t.loc[name]
            return {'volume': none_or_int(row[vol_col]), 'vc': none_or_float(row['vc']),
                    'collisions': int(row[coll_col]), 'vc_rank': none_or_int(row['vc_rank']),
                    'coll_rank': none_or_int(row['coll_rank']), 'comb_rank': none_or_int(row['comb_rank']),
                    'score': none_or_int(row['score']), 'ward_ranks': wr.get(name, {})}

        features.append({
            'id': len(features),
            'name': name,
            'road': r['road'],
            'wards': [int(w) for w in r['wards']],
            'lanes': r['lanes'],
            'capacity': int(r['capacity']),
            'path': [[lat, lon] for lat, lon in path],
            'counts': {y: none_or_int(yearly.loc[name, y]) if name in yearly.index else None for y in COUNT_YEARS},
            'crashes_by_year': {str(y): int(per_year.loc[name, y]) if name in per_year.index and y in per_year.columns else 0
                                for y in CRASH_YEARS},
            'rule': view(rule, 'vol_rule', 'coll_rule', ward_rule),
            'recent': view(recent, 'vol_recent', 'coll_recent', ward_recent),
        })

    # crash points for the heat map: [lat, lon, recent?]
    recent_flag = pd.to_datetime(crashes['AccidentDatetime']) >= RECENT_CRASHES_FROM
    heat = [[round(a, 5), round(b, 5), int(f)] for a, b, f in zip(crashes['crash_lat'], crashes['crash_lon'], recent_flag)]

    # ward boundaries, simplified so the file stays small
    w = wards.copy()
    w['geometry'] = w['geometry'].simplify(0.0002, preserve_topology=True)
    ward_geo = json.loads(w.to_json())
    label_points = {int(n): g.representative_point() for n, g in zip(wards['WARDNO'], wards['geometry'])}
    for f in ward_geo['features']:
        n = int(f['properties']['WARDNO'])
        f['properties'] = {'ward': n, 'name': f['properties']['DIST_NAME'],
                           'label': [round(label_points[n].y, 5), round(label_points[n].x, 5)]}

    no_recent = seg['vol_recent'].isna()
    summary = {
        'segments': int(len(seg)),
        'crash_records': int(len(s['crashesdf'])),
        'crashes_located': int(len(crashes)),
        'crashes_on_segments': int(counted['AccidentNumber'].nunique()),
        'recent_crashes_on_segments': int(recent_crashes['AccidentNumber'].nunique()),
        'segments_no_recent_count': int(no_recent.sum()),
        'segments_counted_once': int((yearly.notna().sum(axis=1) == 1).sum()),
        'crash_date_range': [str(pd.to_datetime(s['crashesdf']['AccidentDatetime']).min().date()),
                             str(pd.to_datetime(s['crashesdf']['AccidentDatetime']).max().date())],
        'recent_crashes_from': str(RECENT_CRASHES_FROM.date()),
        'count_years': COUNT_YEARS,
        'recent_years': RECENT_YEARS,
    }

    data = {'summary': summary, 'segments': features, 'heat': heat, 'wards': ward_geo}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w') as f:
        f.write('// Built by website/tools/build_data.py from the Group 101 analysis. Do not edit by hand.\n')
        f.write('window.SITE_DATA = ')
        json.dump(data, f, separators=(',', ':'))
        f.write(';\n')
    print('wrote', OUT, '(%.0f KB)' % (os.path.getsize(OUT) / 1024))
    print(json.dumps(summary, indent=1))


if __name__ == '__main__':
    main()
