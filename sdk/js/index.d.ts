// Types for the Sharkcrawl JavaScript SDK.

export type Format = "markdown" | "html" | "rawHtml" | "links" | "images" | "summary" | "json";
export type JsonSchema = Record<string, unknown>;

export interface ScrapeOptions {
  formats?: Format[];
  /** JSON Schema for the "json" format. Without it, the key's project JSON model is used. */
  schema?: JsonSchema;
  /** Extra instructions for the model when filling JSON. */
  prompt?: string;
  onlyMainContent?: boolean;
  includeTags?: string[];
  excludeTags?: string[];
  /** Milliseconds to wait after the page loads. */
  waitFor?: number;
  timeout?: number;
}

export interface Document {
  markdown?: string;
  html?: string;
  rawHtml?: string;
  links?: string[];
  images?: string[];
  summary?: string;
  json?: Record<string, unknown>;
  metadata: { title?: string; description?: string; language?: string; sourceURL: string; url?: string; statusCode: number; [k: string]: unknown };
  warning?: string;
}

export interface CrawlOptions {
  limit?: number;
  maxDiscoveryDepth?: number;
  includePaths?: string[];
  excludePaths?: string[];
  crawlEntireDomain?: boolean;
  sitemap?: "skip" | "include" | "only";
  scrapeOptions?: ScrapeOptions;
}

export interface JobStatus {
  success: true;
  status: "scraping" | "completed" | "failed" | "cancelled";
  total: number;
  completed: number;
  creditsUsed: number;
  expiresAt: string;
  next: string | null;
  data: Document[];
  warning?: string;
}

export interface WaitOptions {
  /** Seconds between status checks (default 2). */
  pollInterval?: number;
  onProgress?: (status: JobStatus) => void;
}

export interface MapOptions {
  search?: string;
  limit?: number;
  sitemap?: "skip" | "include" | "only";
}

export interface ExtractOptions {
  schema?: JsonSchema;
  prompt?: string;
  showSources?: boolean;
}

export interface ExtractResult {
  success: boolean;
  status: "processing" | "completed" | "failed" | "cancelled";
  data: Record<string, unknown> | null;
  creditsUsed: number;
  tokensUsed: number;
  sources?: Record<string, string[]>;
  error?: string;
}

export interface Usage {
  remainingCredits: number;
  planCredits: number;
  usedCredits: number;
  usedTokens: number;
  remainingTokens: number;
  billingPeriodStart: string;
  billingPeriodEnd: string;
}

export interface Source {
  url: string;
  mode?: "site" | "list" | "links";
  depth?: number;
  max_pages?: number;
}

export declare class SharkcrawlError extends Error {
  status: number;
  code?: string;
  body?: unknown;
}

declare class Project {
  get(): Promise<{ id: string; name: string; model: string; schema: JsonSchema; checkpoints: string[]; sources: Source[]; rows: number }>;
  rows(options?: { limit?: number; offset?: number; q?: string; since?: string }): Promise<{ total: number; limit: number; offset: number; rows: Array<{ id: string; data: Record<string, string>; sources: string[]; created_at: string; updated_at: string }> }>;
  sources(): Promise<Array<Source & { id: string; last_run: unknown }>>;
  addSources(sources: string | Source | Array<string | Source>, options?: { run?: boolean }): Promise<{ added: number; skipped: number; run_ids: string[] }>;
  scrape(options?: { sourceId?: string; refresh?: boolean }): Promise<{ run_ids: string[] }>;
  runs(): Promise<unknown[]>;
  stopRun(id: string): Promise<{ ok: true }>;
  extract(url: string, options?: { save?: boolean }): Promise<{ url: string; model: string; records: Record<string, unknown>[]; saved: { added: number; merged: number } | null }>;
}

export declare class Sharkcrawl {
  constructor(options?: { apiKey?: string; baseUrl?: string; timeout?: number });
  readonly project: Project;
  scrape(url: string, options?: ScrapeOptions): Promise<Document>;
  crawl(url: string, options?: CrawlOptions & WaitOptions): Promise<JobStatus>;
  startCrawl(url: string, options?: CrawlOptions): Promise<{ success: true; id: string; url: string }>;
  getCrawl(id: string, options?: { skip?: number }): Promise<JobStatus>;
  cancelCrawl(id: string): Promise<{ success: true; status: "cancelled" }>;
  crawlErrors(id: string): Promise<{ errors: Array<{ id: string; url: string; error: string; timestamp: string }> }>;
  batchScrape(urls: string[], options?: ScrapeOptions & WaitOptions): Promise<JobStatus>;
  startBatchScrape(urls: string[], options?: ScrapeOptions): Promise<{ success: true; id: string; url: string; invalidURLs: string[] | null }>;
  getBatchScrape(id: string, options?: { skip?: number }): Promise<JobStatus>;
  cancelBatchScrape(id: string): Promise<{ success: true; status: "cancelled" }>;
  map(url: string, options?: MapOptions): Promise<Array<{ url: string; title?: string }>>;
  extract(urls: string | string[], options?: ExtractOptions & { pollInterval?: number }): Promise<ExtractResult>;
  startExtract(urls: string | string[], options?: ExtractOptions): Promise<{ success: true; id: string }>;
  getExtract(id: string): Promise<ExtractResult>;
  usage(): Promise<Usage>;
  request<T = unknown>(method: string, path: string, body?: unknown): Promise<T>;
}

export default Sharkcrawl;
