"""Model + call defaults (all (default) values to calibrate)."""

DEFAULT_MODEL = "lfm3-vl:latest"  # installed locally; completion + thinking
DEFAULT_OPTIONS = {
    "temperature": 0.2,
    "num_predict": 800,  # thinking models can burn tokens before content
    # We deliberately do NOT cap num_ctx: the user requires the full context
    # window. Measured on this machine (GTX 1050 4 GB): 65k context keeps the
    # model's iSWA "streaming KV" cache active but splits 64% CPU / 36% GPU;
    # 8k context gives 100% GPU at the cost of context. Keep full context.
}
THINK = False  # lfm3-vl emits hidden reasoning otherwise
MAX_RETRIES = 3
CONTEXT_TOKENS = 16000  # user's Ollama context setting; adaptive layer stays under it
