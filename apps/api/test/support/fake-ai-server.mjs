// A tiny OpenAI-compatible chat-completions server for testing Assistant Leo without a real AI key.
// Run: node apps/api/test/support/fake-ai-server.mjs [port]   then set AI_PROVIDER=custom AI_BASE_URL=http://127.0.0.1:<port>/v1 AI_MODEL=fake
// It picks a tool from keywords in the last user message, then answers from the tool result. Streams SSE like OpenAI.
import http from 'node:http';

const port = Number(process.argv[2] || 4599);

function pickTool(text, tools) {
  const t = text.toLowerCase();
  const has = (n) => tools.includes(n);
  const phone = (text.match(/\b\d{10}\b/) || [])[0];
  if (/(add|new|naya|nayi).*(enquiry|lead)/.test(t) && has('add_enquiry')) {
    const name = (text.match(/(?:enquiry|lead)\s*(?:for|:)?\s+([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)/) || [])[1] || 'Test Visitor';
    return ['add_enquiry', { full_name: name, phone: phone || '9876500000', interest: 'morning hatha', source: 'WALK_IN' }];
  }
  if (/(summary|aaj kaisa|today)/.test(t) && has('studio_summary')) return ['studio_summary', {}];
  if (/(batch|fees kitni|pricing|package)/.test(t) && has('list_batches')) return ['list_batches', {}];
  if (/(class|schedule|attendance)/.test(t) && has('list_classes')) return ['list_classes', {}];
  if (/(enquir|lead|follow)/.test(t) && has('list_enquiries')) return ['list_enquiries', { due_only: /follow|due/.test(t) }];
  if (/(fee|due|baaki)/.test(t) && has('outstanding_fees')) return ['outstanding_fees', {}];
  if (/student/.test(t) && has('find_students')) return ['find_students', {}];
  if (/(open|kholo)/.test(t)) return ['open_page', { page: text.replace(/open|kholo/gi, '').trim() }];
  return null;
}

function sse(res, chunks) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
  for (const c of chunks) res.write(`data: ${JSON.stringify(c)}\n\n`);
  res.write('data: [DONE]\n\n');
  res.end();
}

const base = { id: 'fake-1', object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model: 'fake' };

http
  .createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      if (req.url?.endsWith('/models')) return res.end(JSON.stringify({ data: [{ id: 'fake' }] }));
      if (!req.url?.endsWith('/chat/completions')) {
        res.statusCode = 404;
        return res.end('{}');
      }
      const j = JSON.parse(body || '{}');
      const msgs = j.messages || [];
      const last = msgs[msgs.length - 1];
      const tools = (j.tools || []).map((t) => t.function.name);
      if (last?.role === 'tool') {
        let data;
        try {
          data = JSON.parse(last.content);
        } catch {
          data = last.content;
        }
        const text =
          data?.status === 'pending_confirmation'
            ? 'Card is ready, please check it and press Confirm.'
            : `Here is what I found:\n\n\`\`\`\n${JSON.stringify(data).slice(0, 600)}\n\`\`\``;
        return sse(res, [
          { ...base, choices: [{ index: 0, delta: { role: 'assistant', content: '' } }] },
          ...text.match(/.{1,40}/gs).map((p) => ({ ...base, choices: [{ index: 0, delta: { content: p } }] })),
          { ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
        ]);
      }
      const userText = typeof last?.content === 'string' ? last.content.split('\n\n').pop() : '';
      const pick = pickTool(userText, tools);
      if (pick) {
        const [name, args] = pick;
        return sse(res, [
          { ...base, choices: [{ index: 0, delta: { role: 'assistant', tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name, arguments: '' } }] } }] },
          { ...base, choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: JSON.stringify(args) } }] } }] },
          { ...base, choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] },
        ]);
      }
      const text = 'Namaste! Main Leo hoon. Classes, attendance, batches, enquiries ya fees ke baare mein poochiye.';
      return sse(res, [
        { ...base, choices: [{ index: 0, delta: { role: 'assistant', content: text } }] },
        { ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
      ]);
    });
  })
  .listen(port, '127.0.0.1', () => console.log(`fake AI server on http://127.0.0.1:${port}/v1`));
