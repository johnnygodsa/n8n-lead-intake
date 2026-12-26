/** Editable defaults. The build copies this object into the "Config" node of each workflow. */
export const config = {
  defaultCountryCode: '1',
  honeypotField: 'company_website',
  followUpDays: 3,
  notifyChannel: 'slack', // 'slack' or 'email'
  notifyEmailTo: 'sales@example.com',
  notifyEmailFrom: 'leads@example.com',
  llm: { enabled: false, url: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4o-mini' },
  scoring: {
    hot: 60,
    warm: 30,
    rules: [
      { field: 'emailDomain', op: 'notIn', value: ['gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com'], points: 20 },
      { field: 'phone', op: 'exists', points: 15 },
      { field: 'company', op: 'exists', points: 15 },
      { field: 'message', op: 'containsAny', value: ['quote', 'pricing', 'demo', 'budget'], points: 30 },
      { field: 'budget', op: 'gte', value: 5000, points: 20 },
    ],
  },
};
