export interface TokenStore {
  read(signal: AbortSignal): Promise<string | null>;
  save(token: string, signal: AbortSignal): Promise<void>;
}
