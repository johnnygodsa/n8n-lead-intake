return [{ json: { ...config, demoApiUrl: $env.DEMO_API_URL || 'http://127.0.0.1:4010' }, binary: $input.first().binary }];
