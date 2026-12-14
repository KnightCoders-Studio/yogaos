"""Add YogaOS LiveKit signaling to the existing Certbot-managed Nginx site."""
from pathlib import Path
import shutil
import subprocess

site = Path('/etc/nginx/sites-available/yogaos')
backup = Path('/etc/nginx/sites-available/yogaos.before-livekit')
source = site.read_text()
anchor = '    server_name yoga-api.knightcoders.com;'
route = '''    location /rtc {
        proxy_pass http://127.0.0.1:17880;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;
    }

'''
if 'location /rtc {' in source:
    print('LiveKit Nginx route already present.')
    raise SystemExit(0)
start = source.find(anchor)
if start < 0:
    raise SystemExit('YogaOS API server block not found.')
location = source.find('    location / {', start)
if location < 0:
    raise SystemExit('YogaOS API proxy location not found.')
shutil.copy2(site, backup)
site.write_text(source[:location] + route + source[location:])
if subprocess.run(['nginx', '-t'], capture_output=True).returncode:
    shutil.copy2(backup, site)
    raise SystemExit('Nginx rejected LiveKit route; original site restored.')
subprocess.run(['systemctl', 'reload', 'nginx'], check=True)
print('LiveKit signaling route enabled on the existing HTTPS site.')
