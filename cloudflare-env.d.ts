declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    OPENAI_API_KEY?: string;
    OPENAI_ANALYSIS_MODEL?: string;
    OPENAI_TRANSCRIPTION_MODEL?: string;
    SEC_USER_AGENT?: string;
  }
}
