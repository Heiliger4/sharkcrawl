// Chat models from the Ollama library (ollama.com/library) that can fill fields, grouped by
// family. Sizes are approximate downloads of the default (4-bit) build. Any other name from
// the library can still be typed in on the Models page.
const m = (name, sizes, size, note, extra = {}) => ({ name, sizes, size, note, ...extra });

export const CATALOG = [
  {
    family: "Qwen",
    by: "Alibaba",
    models: [
      m("qwen2.5:7b", ["0.5b", "1.5b", "3b", "7b", "14b", "32b", "72b"], "4.7 GB", "Best balance for filling fields; the default", { recommended: true }),
      m("qwen2.5:3b", [], "1.9 GB", "Fast; fits 8 GB servers", { recommended: true }),
      m("qwen2.5:14b", [], "9.0 GB", "More accurate; needs about 16 GB", { recommended: true }),
      m("qwen3:8b", ["0.6b", "1.7b", "4b", "8b", "14b", "30b", "32b"], "5.2 GB", "Newer generation, strong at structured output"),
      m("qwen3:4b", [], "2.6 GB", "Small Qwen3"),
      m("qwen2.5-coder:7b", ["1.5b", "7b", "14b", "32b"], "4.7 GB", "Tuned for code; good with JSON"),
    ],
  },
  {
    family: "Llama",
    by: "Meta",
    models: [
      m("llama3.1:8b", ["8b", "70b", "405b"], "4.9 GB", "Strong general model", { recommended: true }),
      m("llama3.2:3b", ["1b", "3b"], "2.0 GB", "Small and quick"),
      m("llama3.2:1b", [], "1.3 GB", "Tiny; for simple pages"),
      m("llama3.3:70b", [], "43 GB", "Very accurate; needs a large GPU or lots of RAM"),
    ],
  },
  {
    family: "Gemma",
    by: "Google",
    models: [
      m("gemma3:4b", ["1b", "4b", "12b", "27b"], "3.3 GB", "Careful reader, small"),
      m("gemma3:12b", [], "8.1 GB", "Strong mid-size model"),
      m("gemma2:9b", ["2b", "9b", "27b"], "5.4 GB", "Reliable at following formats"),
      m("gemma2:2b", [], "1.6 GB", "Very small"),
    ],
  },
  {
    family: "Mistral",
    by: "Mistral AI",
    models: [
      m("mistral:7b", [], "4.1 GB", "Good at following formats"),
      m("mistral-nemo:12b", [], "7.1 GB", "Long pages, 128k context"),
      m("mistral-small:24b", ["22b", "24b"], "14 GB", "Accurate; needs about 32 GB"),
      m("mixtral:8x7b", ["8x7b", "8x22b"], "26 GB", "Mixture of experts; large"),
    ],
  },
  {
    family: "Phi",
    by: "Microsoft",
    models: [
      m("phi4:14b", [], "9.1 GB", "Strong reasoning for its size"),
      m("phi4-mini:3.8b", [], "2.5 GB", "Small Phi 4"),
      m("phi3.5:3.8b", [], "2.2 GB", "Very small"),
      m("phi3:14b", ["3.8b", "14b"], "7.9 GB", "Older mid-size Phi"),
    ],
  },
  {
    family: "DeepSeek",
    by: "DeepSeek",
    models: [
      m("deepseek-r1:8b", ["1.5b", "7b", "8b", "14b", "32b", "70b"], "4.9 GB", "Reasons before answering; slower"),
      m("deepseek-r1:14b", [], "9.0 GB", "Larger reasoning model"),
    ],
  },
  {
    family: "Others",
    by: "Various",
    models: [
      m("gpt-oss:20b", ["20b", "120b"], "14 GB", "OpenAI open-weight model; needs about 16 GB"),
      m("granite3.3:8b", ["2b", "8b"], "4.9 GB", "IBM; good at extraction tasks"),
      m("command-r:35b", [], "19 GB", "Cohere; built for retrieval and tools"),
      m("aya-expanse:8b", ["8b", "32b"], "5.1 GB", "Cohere; many languages"),
      m("falcon3:7b", ["1b", "3b", "7b", "10b"], "4.6 GB", "TII Falcon 3"),
      m("olmo2:7b", ["7b", "13b"], "4.5 GB", "Fully open model from AI2"),
      m("glm4:9b", [], "5.5 GB", "Zhipu GLM-4; Chinese and English"),
      m("smollm2:1.7b", ["135m", "360m", "1.7b"], "1.8 GB", "Tiny; for testing"),
      m("tinyllama:1.1b", [], "0.6 GB", "Smallest; for testing only"),
    ],
  },
];

// The short "suggested" list shown first.
export const SUGGESTED = CATALOG.flatMap((g) => g.models.filter((x) => x.recommended).map((x) => ({ ...x, family: g.family })));
