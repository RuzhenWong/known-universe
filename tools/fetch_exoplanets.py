"""Bundled copy of the NASA Exoplanet Archive rows (the running server refreshes them daily with the same query).
Output: server/src/main/resources/data/exoplanets.json"""
import datetime, json, os, re, urllib.parse, urllib.request
MAIN = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'server', 'src', 'main')
java = open(os.path.join(MAIN, 'java', 'com', 'knownuniverse', 'astro', 'ExoArchive.java')).read()
query = ''.join(re.findall(r'"([^"]*)"', java[java.index('QUERY ='):java.index('double PC_LY')]))
rows = json.load(urllib.request.urlopen('https://exoplanetarchive.ipac.caltech.edu/TAP/sync?format=json&query=' + urllib.parse.quote(query), timeout=120))
assert len(rows) > 600
json.dump(dict(source='NASA Exoplanet Archive, pscomppars', retrieved=datetime.date.today().isoformat(), rows=rows),
          open(os.path.join(MAIN, 'resources', 'data', 'exoplanets.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(rows), 'planets')
