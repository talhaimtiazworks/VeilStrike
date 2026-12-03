import csv, json, html, pathlib
root = pathlib.Path('.')
ev = json.load(open(root/'docs/evidence/remediation/environments.json'))
records = {r['id']: r for r in ev['records']}
old = list(csv.DictReader(open(root/'docs/V20_ENVIRONMENT_CONVERSION_MATRIX.csv')))
fields = list(old[0].keys())
out = []
for row in old:
    rid = row['id']
    r = records[rid]
    row['destination_region'] = r['region']
    row['planning_cell_anchor'] = r['cell']
    row['original_map'] = r['legacyMap']
    row['title'] = r['title']
    row['code'] = r['code']
    row['persistence_key'] = f"v20.site.{rid}"
    row['conversion_status'] = 'IMPLEMENTED'
    row['verification_status'] = 'VERIFIED' if r['status'] == 'VERIFIED' else 'BLOCKED'
    row['evidence'] = f"docs/evidence/remediation/environments.json#{rid}"
    out.append(row)
with open(root/'docs/V20_ENVIRONMENT_CONVERSION_MATRIX.csv','w',newline='') as f:
    w = csv.DictWriter(f, fieldnames=fields); w.writeheader(); w.writerows(out)

def esc(v): return html.escape(str(v or '')).replace('|','\\|')
lines = [
 '# VEILSTRIKE v20.0.1 — 100-Environment Conversion Matrix',
 '',
 'Status: **remediated conversion with fresh, per-environment evidence**.',
 '',
 'This matrix supersedes the v20.0 conversion matrix for the v20.0.1 remediation',
 'candidate only. Historical v20.0 reports and independent findings are preserved',
 'unchanged. Every row below was freshly checked after the site territory, road',
 'graph, building entrance and collision-registration fixes; no previous VERIFIED',
 'label was reused.',
 '',
 '## Summary',
 '',
 f"- Source environments: {ev['summary']['environments']}",
 f"- Converted: {ev['summary']['environments']}",
 f"- Freshly VERIFIED: {ev['summary']['verified']}",
 f"- Blocked: {ev['summary']['blocked']}",
 f"- Unique world positions: {ev['summary']['uniqueWorldPositions']}",
 f"- Unique cells: {ev['summary']['uniqueCells']}",
 f"- Regions represented: {ev['summary']['regions']}",
 f"- Road spurs connected: {ev['summary']['roads']['sitesWithConnectedSpur']}/100",
 "- Evidence: `docs/evidence/remediation/environments.json`",
 '',
 '## Matrix',
 '',
 '| Code | Title | Original map | Destination region | Cell | World X,Z | Purpose | Interactions | Persistence key | Conversion | Verification | Evidence |',
 '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
]
for row in out:
    r = records[row['id']]
    lines.append('| {} | {} | {} | {} | {} | {}, {} | {} | {} | {} | {} | {} | {} |'.format(
        esc(row['code']), esc(row['title']), esc(row['id']), esc(row['destination_region']),
        esc(row['planning_cell_anchor']), r['world']['x'], r['world']['z'],
        esc(row['purpose']), esc(row['interaction_package']), esc(row['persistence_key']),
        esc(row['conversion_status']), esc(row['verification_status']),
        '`docs/evidence/remediation/environments.json#'+r['id']+'`'))
lines += ['', '## Verification criteria', '',
 'Each row is VERIFIED only when all applicable criteria pass with recorded',
 'evidence in `environments.json`: unique world position, resident cell, terrain',
 'collision, building shell, infrastructure, infrastructure interactions, road',
 'connection, navigation, interactions present, door collision change, clear',
 'exterior entry after opening, interior collision, terminal persistence,',
 'activity persistence, civilians present and vehicle present.', '']
(root/'docs/V20_ENVIRONMENT_CONVERSION_MATRIX.md').write_text('\n'.join(lines))
print('matrix rows', len(out), 'verified', sum(r['verification_status']=='VERIFIED' for r in out))
