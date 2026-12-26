const config = $('Config').first().json;
const items = $input.all().map((item) => item.json);
const rows = items[0]?.rows ?? items.filter((row) => row.id);
const leads = staleLeads(rows, config.followUpDays);
return leads.length ? [{ json: { count: leads.length, _message: digest(leads, config.followUpDays), _slack: escapeSlack(digest(leads, config.followUpDays)) } }] : [];
