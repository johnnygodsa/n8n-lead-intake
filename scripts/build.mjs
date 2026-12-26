// Writes workflows/*.json from src/. `--check` fails when the committed files are out of date.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { config } from '../src/config.js';
import { PARK_PREFIX } from '../src/park.js';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8').replace(/\r\n/g, '\n');

/** Inlines library files ahead of a node script, since Code nodes cannot import project files. */
function code(script, ...libs) {
  const source = [...libs.map((name) => read(`src/${name}.js`)), read(`src/nodes/${script}.js`)]
    .join('\n')
    .replace(/^import (\{[^}]*\}) from 'node:crypto';$/gm, "const $1 = require('crypto');")
    .replace(/^export /gm, '');
  return /\brandomUUID\(/.test(source) ? `const { randomUUID } = require('crypto');\n${source}` : source;
}

const node = (name, type, typeVersion, position, parameters = {}, extra = {}) => ({
  id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
  name,
  type: `n8n-nodes-base.${type}`,
  typeVersion,
  position,
  parameters,
  ...extra,
});
const codeNode = (name, position, jsCode) => node(name, 'code', 2, position, { jsCode });
const note = (name, position, width, height, content, color) =>
  node(name, 'stickyNote', 1, position, { content, width, height, color });
const configNode = (position) =>
  codeNode('Config', position, `const config = ${JSON.stringify(config, null, 2)};\n\n${read('src/nodes/config.js')}`);

const isTrue = (name, position, expression) =>
  node(name, 'if', 2.2, position, {
    conditions: {
      options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
      conditions: [{ id: 'c', leftValue: `={{ ${expression} }}`, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }],
      combinator: 'and',
    },
    options: {},
  });

const http = (name, position, method, url, extra = {}, parameters = {}) =>
  node(name, 'httpRequest', 4.2, position, { method, url, options: { timeout: 10000 }, ...parameters }, extra);
const jsonBody = (expression) => ({ sendBody: true, specifyBody: 'json', jsonBody: `={{ JSON.stringify(${expression}) }}` });
const api = (path) => `={{ $('Config').first().json.demoApiUrl }}${path}`;

const retry = { retryOnFail: true, maxTries: 3, waitBetweenTries: 1000 };
const parkOnError = { ...retry, onError: 'continueErrorOutput' };

const credential = (type, label) => ({ credentials: { [type]: { id: 'REPLACE_ME', name: `${label} (replace)` } } });
const sheet = {
  documentId: { __rl: true, mode: 'id', value: 'REPLACE_WITH_SPREADSHEET_ID' },
  sheetName: { __rl: true, mode: 'name', value: 'Leads' },
};
const sheetsNode = (name, position, parameters, extra) =>
  node(name, 'googleSheets', 4.5, position, { ...parameters, ...sheet }, { ...extra, ...credential('googleSheetsOAuth2Api', 'Google Sheets') });
const sheetsUpsert = (name, position, extra) =>
  sheetsNode(name, position, {
    operation: 'appendOrUpdate',
    columns: { mappingMode: 'autoMapInputData', value: {}, matchingColumns: ['id'], schema: [] },
    options: { cellFormat: 'RAW', handlingExtraData: 'ignoreIt' },
  }, extra);

const storage = {
  demo: {
    load: (position, extra) => http('Load leads', position, 'GET', api('/leads'), extra),
    save: (position, extra) => http('Save lead', position, 'PUT', api('/leads/{{ $json.id }}'), extra, jsonBody('$json')),
    mark: (position, extra) => http('Mark notified', position, 'PUT', api('/leads/{{ $json.id }}'), extra, jsonBody('$json')),
  },
  production: {
    // An empty sheet must still continue, so failures are routed by the "Load failed?" node instead of an error output.
    load: (position) => sheetsNode('Load leads', position, { operation: 'read', options: {} }, { ...retry, onError: 'continueRegularOutput', alwaysOutputData: true }),
    save: (position, extra) => sheetsUpsert('Save lead', position, extra),
    mark: (position, extra) => sheetsUpsert('Mark notified', position, extra),
  },
};

/** Returns the notification nodes, the name of the first one and the names of the last ones. */
function notifier(variant, [x, y], source, subject, extra) {
  if (variant === 'demo') {
    const send = http('Notify', [x, y], 'POST', api("/notify/{{ $('Config').first().json.notifyChannel }}"), extra, jsonBody(`{ text: $('${source}').first().json._message }`));
    return { nodes: [send], entry: 'Notify', exits: ['Notify'], links: [] };
  }
  const route = isTrue('Email channel?', [x, y], "$('Config').first().json.notifyChannel === 'email'");
  const email = node('Send email', 'emailSend', 2.1, [x + 220, y - 100], {
    fromEmail: "={{ $('Config').first().json.notifyEmailFrom }}",
    toEmail: "={{ $('Config').first().json.notifyEmailTo }}",
    subject,
    emailFormat: 'text',
    text: `={{ $('${source}').first().json._message }}`,
    options: {},
  }, { ...extra, ...credential('smtp', 'SMTP') });
  const slack = node('Send Slack', 'slack', 2.3, [x + 220, y + 80], {
    select: 'channel',
    channelId: { __rl: true, mode: 'name', value: '#leads' },
    text: `={{ $('${source}').first().json._slack }}`,
    otherOptions: { includeLinkToWorkflow: false },
  }, { ...extra, ...credential('slackApi', 'Slack') });
  return { nodes: [route, email, slack], entry: route.name, exits: ['Send email', 'Send Slack'], links: [[route.name, 'Send email', 0], [route.name, 'Send Slack', 1]] };
}

function workflow(id, name, nodes, links, settings = {}) {
  const connections = {};
  for (const [from, to, output = 0] of links) {
    const main = ((connections[from] ??= { main: [] }).main);
    while (main.length <= output) main.push([]);
    main[output].push({ node: to, type: 'main', index: 0 });
  }
  return { id, name, nodes, connections, settings: { executionOrder: 'v1', ...settings }, pinData: {}, active: false };
}

const useErrorHandler = { errorWorkflow: 'leadErrorHandler' };

function intake(variant) {
  const store = storage[variant];
  const shift = variant === 'demo' ? 0 : 440;
  const notify = notifier(variant, [700, 340], 'Final record', '=New lead', parkOnError);
  const final = "$('Final record').first().json";
  const guard = variant === 'production';
  const nodes = [
    ...(guard ? [isTrue('Load failed?', [990, 160], '$json.error !== undefined')] : []),
    note('Note: check', [-40, -140], 840, 300, '## 1. Verify and clean\nShared key or HMAC, honeypot, email and E.164 phone.', 7),
    note('Note: score', [840, -140], 1040, 300, '## 2. Dedupe and score\nEdit the rules in **Config**. The LLM summary is off by default.', 7),
    note('Note: park', [700, 600], 700, 240, '## Nothing gets lost\nStore or chat down: answer 202, then the error workflow parks the lead for replay.', 3),
    node('Webhook', 'webhook', 2, [0, 0], { httpMethod: 'POST', path: 'lead-intake', responseMode: 'responseNode', options: { rawBody: true } }, { webhookId: 'lead-intake' }),
    configNode([220, 0]),
    codeNode('Check request', [440, 0], code('check-request', 'auth', 'lead')),
    isTrue('Accepted?', [660, 0], '$json.ok'),
    store.load([880, 0], parkOnError),
    codeNode('Prepare record', [1100, 0], code('prepare', 'dedupe', 'score', 'format')),
    isTrue('Use LLM?', [1320, 0], "$('Config').first().json.llm.enabled && $json._action === 'create'"),
    http('LLM summary', [1540, -20], 'POST', "={{ $('Config').first().json.llm.url }}", { onError: 'continueRegularOutput' }, {
      sendHeaders: true,
      headerParameters: { parameters: [{ name: 'authorization', value: '=Bearer {{ $env.LLM_API_KEY }}' }] },
      ...jsonBody("{ model: $('Config').first().json.llm.model, messages: [{ role: 'system', content: 'Summarise this sales enquiry in one sentence.' }, { role: 'user', content: $json.name + ' | ' + $json.company + ' | ' + $json.message }] }"),
    }),
    codeNode('Add summary', [1760, -20], code('add-summary', 'lead', 'format')),
    node('Final record', 'noOp', 1, [0, 340]),
    store.save([220, 340], parkOnError),
    isTrue('Should notify?', [460, 340], `${final}._notify`),
    ...notify.nodes,
    codeNode('Notified flag', [920 + shift, 340], read('src/nodes/notified.js')),
    store.mark([1140 + shift, 340], { ...retry, onError: 'continueRegularOutput' }),
    node('Respond saved', 'respondToWebhook', 1.1, [1380 + shift, 340], {
      respondWith: 'json',
      responseBody: `={{ JSON.stringify({ status: ${final}._action === 'create' ? 'created' : 'updated', id: ${final}.id }) }}`,
      options: { responseCode: `={{ ${final}._action === 'create' ? 201 : 200 }}` },
    }),
    node('Respond rejected', 'respondToWebhook', 1.1, [440, 680], {
      respondWith: 'json', responseBody: '={{ JSON.stringify($json.response) }}', options: { responseCode: '={{ $json.httpStatus }}' },
    }),
    node('Respond queued', 'respondToWebhook', 1.1, [880, 700], {
      respondWith: 'json', responseBody: '={{ JSON.stringify({ status: "queued" }) }}', options: { responseCode: 202 },
    }),
    node('Park lead', 'stopAndError', 1, [1120, 700], {
      errorMessage: `={{ '${PARK_PREFIX}' + JSON.stringify($('Check request').first().json.lead) }}`,
    }),
  ];
  const links = [
    ['Webhook', 'Config'], ['Config', 'Check request'], ['Check request', 'Accepted?'],
    ['Accepted?', 'Load leads', 0], ['Accepted?', 'Respond rejected', 1],
    ...(guard
      ? [['Load leads', 'Load failed?'], ['Load failed?', 'Respond queued', 0], ['Load failed?', 'Prepare record', 1]]
      : [['Load leads', 'Prepare record', 0], ['Load leads', 'Respond queued', 1]]),
    ['Prepare record', 'Use LLM?'], ['Use LLM?', 'LLM summary', 0], ['Use LLM?', 'Final record', 1],
    ['LLM summary', 'Add summary'], ['Add summary', 'Final record'],
    ['Final record', 'Save lead'], ['Save lead', 'Should notify?', 0], ['Save lead', 'Respond queued', 1],
    ['Should notify?', notify.entry, 0], ['Should notify?', 'Respond saved', 1],
    ...notify.links,
    ...notify.exits.flatMap((exit) => [[exit, 'Notified flag', 0], [exit, 'Respond queued', 1]]),
    ['Notified flag', 'Mark notified'], ['Mark notified', 'Respond saved'],
    ['Respond queued', 'Park lead'],
  ];
  return workflow('leadIntake', 'Lead intake', nodes, links, useErrorHandler);
}

function followUp(variant) {
  const notify = notifier(variant, [1100, 0], 'Build digest', '=Leads waiting for follow-up', retry);
  const nodes = [
    node('Every day', 'scheduleTrigger', 1.2, [0, -100], { rule: { interval: [{ triggerAtHour: 9 }] } }),
    node('Run now', 'manualTrigger', 1, [0, 100]),
    configNode([220, 0]),
    storage[variant].load([440, 0], retry),
    codeNode('Build digest', [660, 0], code('digest', 'followup', 'format')),
    ...notify.nodes,
  ];
  const links = [
    ['Every day', 'Config'], ['Run now', 'Config'], ['Config', 'Load leads'], ['Load leads', 'Build digest'],
    ['Build digest', notify.entry], ...notify.links,
  ];
  return workflow('leadFollowUp', 'Lead follow-up', nodes, links, useErrorHandler);
}

function errorHandler() {
  const table = { __rl: true, mode: 'name', value: 'failed_leads' };
  const ensureTable = (name, position) =>
    node(name, 'dataTable', 1, position, {
      resource: 'table',
      operation: 'create',
      tableName: 'failed_leads',
      columns: { column: ['submissionId', 'payload', 'error', 'executionId', 'failedAt'].map((column) => ({ name: column, type: 'string' })) },
      options: { createIfNotExists: true },
    });
  const bySubmission = (value) => ({ matchType: 'allConditions', filters: { conditions: [{ keyName: 'submissionId', condition: 'eq', keyValue: value }] } });
  const nodes = [
    note('Note: store', [-40, -160], 940, 320, '## Store failures\nEach failed lead becomes one row in the `failed_leads` data table.', 3),
    note('Note: replay', [-40, 200], 1500, 380, '## Replay\nHourly, or on demand. A row is deleted only after intake answers 200 or 201.', 4),
    node('On workflow error', 'errorTrigger', 1, [0, 0]),
    ensureTable('Ensure table', [220, 0]),
    codeNode('Failed row', [440, 0], code('failed-row', 'park')),
    node('Store failed lead', 'dataTable', 1, [660, 0], {
      operation: 'upsert',
      dataTableId: table,
      ...bySubmission('={{ $json.submissionId }}'),
      columns: { mappingMode: 'autoMapInputData', value: {} },
      options: {},
    }),
    node('Every hour', 'scheduleTrigger', 1.2, [0, 300], { rule: { interval: [{ field: 'hours' }] } }),
    node('Replay now', 'manualTrigger', 1, [0, 460]),
    ensureTable('Ensure table for replay', [220, 380]),
    node('Read failed leads', 'dataTable', 1, [440, 380], {
      operation: 'get',
      dataTableId: table,
      matchType: 'allConditions',
      filters: { conditions: [{ keyName: 'payload', condition: 'isNotEmpty' }] },
      returnAll: true,
    }),
    http('Send to intake again', [660, 380], 'POST', '={{ $env.LEAD_INTAKE_URL }}', { onError: 'continueRegularOutput' }, {
      sendHeaders: true,
      headerParameters: { parameters: [{ name: 'x-lead-key', value: '={{ $env.LEAD_WEBHOOK_KEY }}' }] },
      sendBody: true,
      contentType: 'raw',
      rawContentType: 'application/json',
      body: '={{ $json.payload }}',
      options: { timeout: 30000, response: { response: { fullResponse: true, neverError: true } } },
    }),
    isTrue('Saved?', [900, 380], '[200, 201].includes($json.statusCode)'),
    node('Remove from table', 'dataTable', 1, [1140, 360], {
      operation: 'deleteRows',
      dataTableId: table,
      ...bySubmission("={{ $('Read failed leads').item.json.submissionId }}"),
      options: {},
    }),
  ];
  const links = [
    ['On workflow error', 'Ensure table'], ['Ensure table', 'Failed row'], ['Failed row', 'Store failed lead'],
    ['Every hour', 'Ensure table for replay'], ['Replay now', 'Ensure table for replay'],
    ['Ensure table for replay', 'Read failed leads'], ['Read failed leads', 'Send to intake again'],
    ['Send to intake again', 'Saved?'], ['Saved?', 'Remove from table', 0],
  ];
  return workflow('leadErrorHandler', 'Lead error handler', nodes, links);
}

const files = {
  'workflows/lead-intake.json': intake('demo'),
  'workflows/error-handler.json': errorHandler(),
  'workflows/follow-up.json': followUp('demo'),
  'workflows/production/lead-intake.json': intake('production'),
  'workflows/production/follow-up.json': followUp('production'),
};

mkdirSync(new URL('workflows/production/', root), { recursive: true });
let stale = 0;
for (const [path, content] of Object.entries(files)) {
  const next = JSON.stringify(content, null, 2) + '\n';
  if (!process.argv.includes('--check')) writeFileSync(new URL(path, root), next);
  else if (read(path) !== next) {
    console.error(`${path} is out of date. Run: npm run build`);
    stale++;
  }
}
process.exit(stale ? 1 : 0);
