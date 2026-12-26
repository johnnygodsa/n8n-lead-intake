const data = $('Prepare record').first().json;
const summary = clean($input.first().json.choices?.[0]?.message?.content, 500);
if (!summary) return [{ json: data }];
return [{ json: { ...data, notes: [data.notes, `AI summary: ${summary}`].filter(Boolean).join('\n'), _message: `${data._message}\nSummary: ${summary}`, _slack: `${data._slack}\nSummary: ${escapeSlack(summary)}` } }];
