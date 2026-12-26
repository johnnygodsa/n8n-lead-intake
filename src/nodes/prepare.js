const config = $('Config').first().json;
const { lead } = $('Check request').first().json;
const items = $input.all().map((item) => item.json);
const rows = items[0]?.rows ?? items.filter((row) => row.id);

const { row, action, notify } = buildRow({
  existing: findDuplicate(rows, lead),
  lead,
  ...scoreLead(lead, config.scoring),
  now: new Date().toISOString(),
  id: randomUUID(),
});
return [{ json: { ...row, _action: action, _notify: notify, _message: leadMessage(row), _slack: escapeSlack(leadMessage(row)) } }];
