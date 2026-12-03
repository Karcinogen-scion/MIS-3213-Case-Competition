"""Build the data file the website reads (website/data/site-data.js) from the group's master analysis.

Runs the analysis cells of the group's notebook (tools/source/UpdatedData_Q1-5_Group101.ipynb, the notebook
that produced Norman_Priority_Rankings.xlsx and the slide numbers) on the raw files in the repository folder,
with the group's checked lane counts (tools/source/lanes_lookup.csv). Then it adds what the website needs:

  * the "Recent" view next to the City's rule: FY25-FY26 traffic counts and crashes since July 2024,
    ranked with the group's own ranking function and the same rules as its single-year lists,
  * each segment's traffic count for every count year and its crashes per year,
  * citywide and in-ward rankings for both views,
  * each segment's road line (the group's notebook traces it from the crashes on the road),
  * crash points for the heat map, and the ward boundaries.

Usage (from the repository folder):
    python3 website/tools/build_data.py
"""
import contextlib
import io
import json
import math
import os
import shutil
import tempfile
import warnings

import pandas as pd

warnings.filterwarnings('ignore')
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(REPO, 'website', 'data', 'site-data.js')
NOTEBOOK = os.path.join(HERE, 'source', 'UpdatedData_Q1-5_Group101.ipynb')
LANES = os.path.join(HERE, 'source', 'lanes_lookup.csv')
RAW_FILES = ['ACOG FY19.xlsx', 'ACOG FY21.xlsx', 'ACOG FY23.xlsx', 'ACOG FY25.xlsx', 'ACOG FY26.xlsx',
             'Traffic_Project_OU_FALL_PROJECT.xlsx', 'Code_Book.xlsx', 'Council_Wards_4934068591990916100.geojson']
LAST_ANALYSIS_CELL = 43          # cells 0-43: load, clean, segments, lanes, crashes, wards, segment table, rankings

RECENT_YEARS = ['FY25', 'FY26']                     # the last two count years
RECENT_CRASHES_FROM = pd.Timestamp('2024-07-01')    # start of FY25 (Norman's fiscal year starts July 1)
CRASH_YEARS = list(range(2016, 2027))


def run_master_notebook():
    """Run the group's analysis cells in a temporary folder holding the raw files and the checked lanes."""
    work = tempfile.mkdtemp(prefix='norman_site_')
    os.makedirs(os.path.join(work, 'data'))
    for name in RAW_FILES:
        shutil.copy(os.path.join(REPO, name), os.path.join(work, 'data', name))
    shutil.copy(LANES, os.path.join(work, 'data', 'lanes_lookup.csv'))
    nb = json.load(open(NOTEBOOK))
    state = {'display': lambda *a, **k: None}
    old = os.getcwd()
    os.chdir(work)                      # the notebook reads 'data/' when it is not running in Colab
    try:
        for cell in nb['cells'][:LAST_ANALYSIS_CELL + 1]:
            if cell['cell_type'] != 'code':
                continue
            with contextlib.redirect_stdout(io.StringIO()):
                exec(''.join(cell['source']), state)
            plt.close('all')
    finally:
        os.chdir(old)
        shutil.rmtree(work, ignore_errors=True)
    return state


def none_or_int(v):
    if v is None or v is pd.NA or (isinstance(v, float) and math.isnan(v)):
        return None
    return int(v)


def none_or_float(v, digits=3):
    if v is None or v is pd.NA or (isinstance(v, float) and math.isnan(v)):
        return None
    return round(float(v), digits)


def main():
    s = run_master_notebook()
    add_rankings = s['add_rankings']
    segment_summary = s['segment_summary']          # the table every question uses (as in the workbook)
    segments = s['segments']                        # same rows, with the drawn road line
    crash_segments = s['crash_segments']
    crashes = s['crashes']
    counts = s['counts']
    wards = s['wards']

    usable = counts[counts['in_study'] & counts['volume'].notna() & counts['segment'].notna()]
    yearly = usable.pivot_table(index='segment', columns='fy', values='volume', aggfunc='max').reindex(columns=s['COUNT_YEARS'])
    ranked_crashes = crash_segments[crash_segments['counted']].copy()
    recent_crashes = ranked_crashes[ranked_crashes['date'] >= RECENT_CRASHES_FROM]
    per_year = ranked_crashes.groupby(['segment', ranked_crashes['date'].dt.year]).size().unstack(fill_value=0)

    base = segment_summary[['segment', 'wards', 'lanes', 'capacity', 'volume', 'vc', 'collisions']].copy()
    recent_table = base[['segment', 'wards', 'lanes', 'capacity']].copy()
    recent_table['volume'] = recent_table['segment'].map(yearly[RECENT_YEARS].max(axis=1))
    recent_table['vc'] = (recent_table['volume'] / recent_table['capacity']).round(3)
    recent_table['collisions'] = recent_table['segment'].map(recent_crashes.groupby('segment').size()).fillna(0).astype(int)

    def ranked(table, single_period):
        r = add_rankings(table)
        if single_period:                  # the group's rule for one-period lists: no count -> no V/C or combined rank
            r.loc[r['volume'].isna(), ['vc_rank', 'combined_rank']] = pd.NA
            r.loc[r['collisions'] == 0, 'collision_rank'] = pd.NA
        return r.set_index('segment')

    def ward_ranks(table, single_period):
        out = {}
        rows = table.assign(ward=table['wards'].str.split(', ')).explode('ward').dropna(subset=['ward'])
        rows = rows[rows['ward'] != '']
        for ward, part in rows.groupby('ward'):
            r = ranked(part.drop(columns=['ward']), single_period)
            for name, row in r.iterrows():
                out.setdefault(name, {})[int(ward)] = {'vc': none_or_int(row['vc_rank']),
                                                      'coll': none_or_int(row['collision_rank']),
                                                      'comb': none_or_int(row['combined_rank'])}
        return out

    rule, recent = ranked(base, False), ranked(recent_table, True)
    ward_rule, ward_recent = ward_ranks(base, False), ward_ranks(recent_table, True)

    # check: the City-rule view reproduces the group's citywide ranking
    assert (rule['combined_rank'] == s['city'].set_index('segment')['combined_rank']).all()

    def view(r, wr, name):
        row = r.loc[name]
        return {'volume': none_or_int(row['volume']), 'vc': none_or_float(row['vc']),
                'collisions': int(row['collisions']), 'vc_rank': none_or_int(row['vc_rank']),
                'coll_rank': none_or_int(row['collision_rank']), 'comb_rank': none_or_int(row['combined_rank']),
                'score': none_or_int(row['combined_score']), 'ward_ranks': wr.get(name, {})}

    geom = segments.set_index('segment').geometry
    features = []
    for _, row in segment_summary.iterrows():
        name = row['segment']
        line = geom[name]
        features.append({
            'id': len(features),
            'name': name,
            'road': row['road'],
            'wards': [int(w) for w in str(row['wards']).split(', ') if w],
            'lanes': str(row['lanes']),
            'capacity': int(row['capacity']),
            'path': [[round(lat, 6), round(lon, 6)] for lon, lat in line.coords],
            'counts': {y: none_or_int(yearly.loc[name, y]) if name in yearly.index else None for y in s['COUNT_YEARS']},
            'crashes_by_year': {str(y): int(per_year.loc[name, y]) if name in per_year.index and y in per_year.columns else 0
                                for y in CRASH_YEARS},
            'rule': view(rule, ward_rule, name),
            'recent': view(recent, ward_recent, name),
        })

    located = crashes[crashes['crash_lat'].notna() & ~crashes['private']]
    heat = [[round(a, 5), round(b, 5), int(d >= RECENT_CRASHES_FROM)]
            for a, b, d in zip(located['crash_lat'], located['crash_lon'], located['date'])]

    w = wards.copy()
    label_points = {int(n): g.representative_point() for n, g in zip(w['WARDNO'], w['geometry'])}
    w['geometry'] = w['geometry'].simplify(0.0002, preserve_topology=True)
    ward_geo = json.loads(w.to_json())
    for f in ward_geo['features']:
        n = int(f['properties']['WARDNO'])
        f['properties'] = {'ward': n, 'name': f['properties']['DIST_NAME'],
                           'label': [round(label_points[n].y, 5), round(label_points[n].x, 5)]}

    placed = crashes['segments'].apply(len).gt(0)
    summary = {
        'segments': int(len(segment_summary)),
        'crash_records': int(len(crashes)),
        'crashes_located': int(len(located)),
        'crashes_placed': int(placed.sum()),
        'crashes_on_segments': int(ranked_crashes['AccidentNumber'].nunique()),
        'recent_crashes_on_segments': int(recent_crashes['AccidentNumber'].nunique()),
        'count_records': int(len(counts[counts['lat'].notna()])),
        'segments_no_recent_count': int(recent_table['volume'].isna().sum()),
        'segments_counted_once': int((yearly.notna().sum(axis=1) == 1).sum()),
        'crash_date_range': [str(crashes['date'].min().date()), str(crashes['date'].max().date())],
        'recent_crashes_from': str(RECENT_CRASHES_FROM.date()),
        'count_years': s['COUNT_YEARS'],
        'recent_years': RECENT_YEARS,
        'source': 'UpdatedData_Q1-5_Group101.ipynb (group master analysis)',
    }

    data = {'summary': summary, 'segments': features, 'heat': heat, 'wards': ward_geo}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w') as f:
        f.write('// Built by website/tools/build_data.py from the Group 101 master analysis. Do not edit by hand.\n')
        f.write('window.SITE_DATA = ')
        json.dump(data, f, separators=(',', ':'))
        f.write(';\n')
    print('wrote', OUT, '(%.0f KB)' % (os.path.getsize(OUT) / 1024))
    print(json.dumps(summary, indent=1))


if __name__ == '__main__':
    main()
