"""Screenshots of the Database Compare tab for the README, from the running test stack.

    python3 testkit/e2e/dbcompare_seed.py && python3 testkit/e2e/dbcompare_check.py   # a project with a finished run
    python3 testkit/product_screenshots.py [output folder, default docs/images]

The project made by the check is renamed to a readable name first. Pictures are shrunk like the platform's (screenshots.py).
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import lib  # noqa: E402
from screenshots import shrink  # noqa: E402
from ui import Session  # noqa: E402

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', 'docs', 'images')
os.makedirs(OUT, exist_ok=True)


def name_the_project():
    a = lib.Api(); a.login()
    ids = json.load(open('/tmp/dbc_ids.json'))
    p = a.call('GET', f"/api/dbcompare/projects/{ids['pid']}")
    p = p.get('project', p)
    a.call('PATCH', f"/api/dbcompare/projects/{ids['pid']}", {'version': p['version'], 'name': 'Shop migration check',
                                                               'description': 'Old shop database against the new one'})
    return ids


def shoot(ids):
    with Session() as s:
        pg = s.login()
        pg.click('#tab-dbcompare'); pg.mouse.move(1200, 600); pg.wait_for_timeout(3000)

        def sub(label, name, wait=3000):
            pg.get_by_role('tab', name=label, exact=True).first.click(); pg.mouse.move(1200, 650); pg.wait_for_timeout(wait)
            pg.screenshot(path=f'{OUT}/{name}.png'); print('  ', name)
        sub('Overview', 'dbc_overview')
        sub('Connections', 'dbc_connections')
        sub('Mapping', 'dbc_mapping')
        sub('Results', 'dbc_results', 4000)
        sub('History & reports', 'dbc_history')
        bad = [e for e in s.errors if 'favicon' not in e]
        if bad:
            print('console errors:', bad[:5])


if __name__ == '__main__':
    shoot(name_the_project())
    shrink()
