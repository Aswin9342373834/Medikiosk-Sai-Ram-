const axios = require('axios');
const ollamaService = require('../services/ollamaService');

const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL || process.env.OLLAMA_URL || 'http://localhost:11434';
const runIntegration = process.env.RUN_OLLAMA_INTEGRATION === 'true' ? describe : describe.skip;

runIntegration('Ollama Real Connectivity Integration Suite', () => {
  test('1. Connects to real Ollama service and lists available models', async () => {
    const response = await axios.get(`${OLLAMA_BASE_URL}/api/tags`, { timeout: 5000 });
    expect(response.status).toBe(200);
    expect(Array.isArray(response.data?.models)).toBe(true);
  });

  test('2. Generates real clinical intake summary from Ollama when model is available', async () => {
    const activeModel = await ollamaService.getAvailableModel();
    expect(activeModel).toBeTruthy();

    const result = await ollamaService.generateClinicalSummary({
      presentingComplaint: 'Acute chest pain for 2 hours',
      historyOfPresentIllness: 'Substernal chest discomfort radiating to left arm',
      pastMedicalHistory: ['Hypertension'],
      allergies: ['Penicillin']
    });

    expect(result.summary).toBeDefined();
    expect(Array.isArray(result.summary.redFlags)).toBe(true);
    expect(result.summary.redFlags.length).toBeGreaterThan(0);
  }, 60000);
});
