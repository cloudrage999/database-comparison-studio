"""Quick compare (guided DB Compare for non-technical users), end to end in the browser on the two seeded PostgreSQL schemas
(run dbcompare_seed.py first): choose the databases, the tables, check the keys, run, read the verdict, open the differences;
a second pass reuses the same quick mapping. Also checks the plain-language verdict and the redesigned report."""
import os, sys, time, uuid
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, '..'))
import ui
from lib import Api
fails = []
def ok(c, m):
    print(('PASS ' if c else 'FAIL ') + m)
    if not c: fails.append(m)

a = Api(); a.login(); c = a.call
name = 'Quick E2E ' + uuid.uuid4().hex[:5]
p = c('POST', '/api/dbcompare/projects', {'name': name, 'description': 'quick compare test', 'tags': ['test']})
import os as _os
PG_USER, PG_PW = _os.getenv('KIT_PG_USER', 'app'), _os.getenv('KIT_PG_PASSWORD', 'app')
base = {'host': '127.0.0.1', 'port': 5432, 'database': _os.getenv('DBC_SEED_DB', 'dbcompare_seed'), 'username': PG_USER, 'tls': {'mode': 'disable'}}
cs = c('POST', f"/api/dbcompare/projects/{p['id']}/connections", {'name': 'Shop old', 'engine': 'postgres', 'environment': 'test', 'params': {**base, 'schemas': ['shop_src']}, 'password': PG_PW})
ct = c('POST', f"/api/dbcompare/projects/{p['id']}/connections", {'name': 'Shop new', 'engine': 'postgres', 'environment': 'development', 'params': {**base, 'schemas': ['shop_tgt']}, 'password': PG_PW})
os.makedirs('/tmp/shots', exist_ok=True)
with ui.Session() as s:
    pg = s.login()
    pg.evaluate("window.dispatchEvent(new CustomEvent('app:navigate',{detail:'dbcompare'}))"); pg.wait_for_timeout(1500)
    pg.locator('[role="tab"]:has-text("Overview")').first.click(); pg.wait_for_timeout(800)
    pg.select_option('select[aria-label="Current project"]', label=name); pg.wait_for_timeout(1200)
    ok(pg.locator('[data-testid="dbc-quick-cta"]').is_visible(), 'Overview offers Quick compare first')
    pg.locator('[data-testid="dbc-quick-cta"]').click(); pg.wait_for_timeout(1200)
    ok(pg.locator('[data-testid="dbc-quick"]').is_visible(), 'the wizard opens')
    pg.select_option('select[aria-label="source database"]', value=str(cs['id']))
    pg.select_option('select[aria-label="target database"]', value=str(ct['id'])); pg.wait_for_timeout(400)
    pg.screenshot(path='/tmp/shots/quick-1.png', full_page=True)
    pg.locator('button:has-text("Next: choose the tables")').click()
    pg.locator('text=2 · Choose the tables to compare').wait_for(timeout=60000); pg.wait_for_timeout(600)
    rows = pg.locator('[data-testid="dbc-quick"] li input[type="checkbox"]')
    ok(rows.count() == 2, f'both table pairs offered ({rows.count()})')
    ok(pg.locator('text=customers').count() > 0 and pg.locator('text=clients').count() > 0, 'customers → clients paired')
    pg.locator('[data-testid="dbc-quick"] button:text-is("All")').click()
    pg.screenshot(path='/tmp/shots/quick-2.png', full_page=True)
    pg.locator('button:has-text("Next: check the matching")').click()
    pg.locator('text=3 · Check how the rows are matched').wait_for(timeout=60000); pg.wait_for_timeout(600)
    ok(pg.locator('text=Rows are matched by').count() == 2, 'a key is explained for each table')
    ok(pg.locator('text=compared to the millisecond').count() == 1, 'the time precision difference is explained and handled')
    pg.screenshot(path='/tmp/shots/quick-3.png', full_page=True)
    pg.locator('button:has-text("Next: ready to compare")').click()
    pg.locator('button:has-text("Start the comparison")').wait_for(timeout=60000); pg.wait_for_timeout(400)
    pg.screenshot(path='/tmp/shots/quick-4.png', full_page=True)
    pg.locator('button:has-text("Start the comparison")').click()
    pg.locator('[data-testid="dbc-verdict"]').wait_for(timeout=180000); pg.wait_for_timeout(800)
    lvl = pg.locator('[data-testid="dbc-verdict"]').get_attribute('data-level')
    txt = pg.locator('[data-testid="dbc-verdict"]').inner_text()
    ok(lvl == 'minor' and 'Small differences found' in txt, f'verdict: {lvl}')
    ok('rows were compared across 2 tables' in txt, 'verdict explains the totals in words')
    pg.screenshot(path='/tmp/shots/quick-5.png', full_page=True)
    pg.locator('button:has-text("See the differences")').click(); pg.wait_for_timeout(2500)
    ok(pg.locator('[data-testid="dbc-verdict"]').count() == 1 and pg.locator('text=Only in source').count() > 0, 'Results open with the verdict and plain labels')
    ok(pg.locator('text=in source · in target').count() == 0, 'no blank "in source · in target" text')
    pg.screenshot(path='/tmp/shots/quick-6.png', full_page=True)
    # a second pass reuses the quick mapping
    pg.locator('[role="tab"]:has-text("Quick compare")').click(); pg.wait_for_timeout(800)
    pg.select_option('select[aria-label="source database"]', value=str(cs['id'])); pg.select_option('select[aria-label="target database"]', value=str(ct['id']))
    pg.locator('button:has-text("Next: choose the tables")').click(); pg.locator('text=2 · Choose the tables to compare').wait_for(timeout=60000)
    maps = c('GET', f"/api/dbcompare/projects/{p['id']}/mappings")['mappings']
    ok(len(maps) == 1 and maps[0]['name'].startswith('Quick · '), f'the quick mapping is reused ({len(maps)})')
    # the same connection twice is refused in words
    pg.locator('button:has-text("Back")').click(); pg.wait_for_timeout(400)
    pg.select_option('select[aria-label="target database"]', value=str(cs['id']))
    pg.locator('button:has-text("Next: choose the tables")').click(); pg.wait_for_timeout(1200)
    ok(pg.locator('[role="alert"]:has-text("two different databases")').count() == 1, 'the same database twice is explained')
    ok(not [e for e in s.errors if 'favicon' not in e], f'no console errors {s.errors[:3]}')
    bad = [f for f in s.failed if not f.startswith('401')]
    ok(not bad, f'no failed requests {bad[:3]}')
runs = c('GET', f"/api/dbcompare/projects/{p['id']}/runs")['runs']
rep = a.call('GET', f"/api/dbcompare/runs/{runs[0]['id']}/report", raw=True).decode()
ok('Small differences found' in rep and 'Columns that differ most' in rep and '<b>balance</b>' in rep, 'report: verdict, column chart, values')
print('FAILED' if fails else 'ALL PASSED')
sys.exit(1 if fails else 0)
