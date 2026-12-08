export type AppEnvironment = {
  DB?: D1Database;
  OPENAI_API_KEY?: string;
  OPENAI_ANALYSIS_MODEL?: string;
  OPENAI_TRANSCRIPTION_MODEL?: string;
  SEC_USER_AGENT?: string;
  REQUEST_LOGGING?: string;
};

export function getCapabilities(env: AppEnvironment) {
  const aiConfigured = Boolean(env.OPENAI_API_KEY?.trim());
  const storageConfigured = Boolean(env.DB);
  const analysisModel = env.OPENAI_ANALYSIS_MODEL || 'gpt-5-mini';
  const transcriptionModel = env.OPENAI_TRANSCRIPTION_MODEL || 'gpt-transcribe';
  return {
    mode: aiConfigured && storageConfigured ? 'live' : 'demo',
    aiConfigured,
    storageConfigured,
    liveAnalysisReady: aiConfigured && storageConfigured,
    secConfigured: Boolean(env.SEC_USER_AGENT && env.DB),
    requiresSignIn: true,
    architectureVersion: '2.0.0',
    workspaceRoles: ['owner', 'analyst', 'reviewer', 'viewer'],
    independentApprovalRequired: true,
    durableExecutions: storageConfigured,
    executionMode: 'synchronous_with_durable_ledger',
    analysisModel,
    transcriptionModel,
    limits: { audioBytes: 25_000_000, transcriptCharacters: 80_000, transcriptSegments: 600, dailyProviderCallsPerUser: 12, dailyProviderCallsPerWorkspace: 24, dailyProviderCallsTotal: 48 },
    transcriptionTimestamps: transcriptionModel === 'whisper-1',
    transcriptionSpeakers: false,
    warnings: transcriptionModel === 'whisper-1' ? ['whisper-1 compatibility mode is deprecated and is scheduled to shut down on February 26, 2027.'] : [],
  };
}
