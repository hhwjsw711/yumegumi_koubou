import time
import logging
import yaml
from pathlib import Path

logger = logging.getLogger(__name__)

CONFIG_PATH = Path(__file__).parent.parent / "config" / "agent.yaml"
try:
    with open(CONFIG_PATH, "r", encoding="utf-8") as f:
        config = yaml.safe_load(f)
        PRICING = config.get("pricing", {})
except Exception as e:
    logger.warning(f"Failed to load pricing from agent.yaml: {e}")
    PRICING = {}


class MetricsTracker:
    def __init__(self):
        self.metrics = []
        self.total_cost_usd = 0.0
        self.total_time_sec = 0.0

    def add_gemini_metric(
        self,
        agent_name: str,
        model_name: str,
        duration_sec: float,
        prompt_tokens: int,
        completion_tokens: int,
    ):
        input_cost = 0.0
        output_cost = 0.0

        # 料金計算
        rates = PRICING.get(model_name, {})
        input_cost = (prompt_tokens / 1_000_000) * rates.get("input_rate_per_m", 0.075)
        output_cost = (completion_tokens / 1_000_000) * rates.get(
            "output_rate_per_m", 0.30
        )

        cost_usd = input_cost + output_cost

        self._add_metric(agent_name, model_name, duration_sec, cost_usd)

    def add_imagen_metric(
        self, agent_name: str, model_name: str, duration_sec: float, image_count: int
    ):
        rates = PRICING.get(model_name, {})
        cost_usd = image_count * rates.get("per_image", 0.03)

        self._add_metric(agent_name, model_name, duration_sec, cost_usd)

    def add_custom_metric(
        self, agent_name: str, duration_sec: float, cost_usd: float = 0.0
    ):
        self._add_metric(agent_name, "custom", duration_sec, cost_usd)

    def _add_metric(
        self, agent_name: str, model_name: str, duration_sec: float, cost_usd: float
    ):
        self.metrics.append(
            {
                "agent_name": agent_name,
                "model_name": model_name,
                "duration_sec": round(duration_sec, 2),
                "cost_usd": round(cost_usd, 6),
            }
        )
        self.total_cost_usd += cost_usd
        self.total_time_sec += duration_sec

    def get_summary(self):
        return {
            "total_processing_time_sec": round(self.total_time_sec, 2),
            "total_cost_usd": round(self.total_cost_usd, 6),
            "agent_metrics": self.metrics,
        }
