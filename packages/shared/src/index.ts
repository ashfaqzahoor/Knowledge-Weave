export const APP_NAME = "Knowledge Weave";
export const API_VERSION = "v1";

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    requestId?: string;
  };
}

export interface HealthResponse {
  service: "conversation-knowledge-api";
  status: "ok";
}
