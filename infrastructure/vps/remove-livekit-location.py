from pathlib import Path

site = Path('/etc/nginx/sites-available/yogaos')
contents = site.read_text()
start = contents.find('    location /rtc {')
if start < 0:
    raise SystemExit('LiveKit route already absent.')
end = contents.index('    }', start) + len('    }')
if contents[end:end + 2] == '\n\n':
    end += 2
site.write_text(contents[:start] + contents[end:])
