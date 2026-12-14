from pathlib import Path

site = Path('/etc/nginx/sites-available/yogaos')
contents = site.read_text()
if 'location /rtc {' in contents:
    raise SystemExit('LiveKit route already installed.')

api_start = contents.index('    server_name yoga-api.knightcoders.com;')
insert_at = contents.index('    location / {', api_start)
location = '''    location /rtc {
        proxy_pass http://127.0.0.1:17880;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 86400s;
    }

'''
site.write_text(contents[:insert_at] + location + contents[insert_at:])
