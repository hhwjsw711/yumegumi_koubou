import json
import logging
from typing import Any, Callable, Dict, List, Optional
from google import genai
from google.genai import types

logger = logging.getLogger(__name__)

class Agent:
    def __init__(self, name: str, description: str):
        self.name = name
        self.description = description

    def run(self, context: dict) -> dict:
        raise NotImplementedError()

class LlmAgent(Agent):
    def __init__(self, name: str, description: str, model: str, instruction: str, output_key: str, prompt_builder: Callable[[dict], tuple[list, str]] = None):
        super().__init__(name, description)
        self.model = model
        self.instruction = instruction
        self.output_key = output_key
        import os; self.client = genai.Client(api_key=os.environ.get("GEMINI_API_KEY", "dummy_key"))
        self.prompt_builder = prompt_builder

    def run(self, context: dict) -> dict:
        logger.info(f"Running LlmAgent: {self.name}")
        
        contents = []
        sys_instruction = self.instruction
        
        if self.prompt_builder:
            image_parts, text_prompt = self.prompt_builder(context)
            contents.extend(image_parts)
            contents.append(text_prompt)
        else:
            # Fallback naive approach
            prompt = context.get("current_prompt", "")
            contents.append(prompt)

        try:
            resp = self.client.models.generate_content(
                model=self.model,
                contents=contents,
                config={
                    "system_instruction": [sys_instruction] if sys_instruction else None,
                    "response_mime_type": "application/json",
                },
            )
            
            try:
                data = json.loads(resp.text)
                if isinstance(data, dict) and "response" in data:
                    data = json.loads(data["response"])
            except json.JSONDecodeError:
                data = resp.text

            context[self.output_key] = data
            return context
        except Exception as e:
            logger.error(f"Error in {self.name}: {e}")
            context[self.output_key] = None
            return context

class LoopAgent(Agent):
    def __init__(self, name: str, description: str, max_iterations: int, sub_agents: List[Agent], condition: Callable[[dict], bool]):
        super().__init__(name, description)
        self.max_iterations = max_iterations
        self.sub_agents = sub_agents
        self.condition = condition

    def run(self, context: dict) -> dict:
        logger.info(f"Running LoopAgent: {self.name}")
        for i in range(self.max_iterations):
            logger.info(f"Loop iteration {i+1}/{self.max_iterations}")
            for agent in self.sub_agents:
                context = agent.run(context)
            if self.condition(context):
                logger.info(f"Loop condition met. Exiting loop.")
                break
        return context

class SequentialAgent(Agent):
    def __init__(self, name: str, description: str, sub_agents: List[Agent]):
        super().__init__(name, description)
        self.sub_agents = sub_agents

    def run(self, context: dict) -> dict:
        logger.info(f"Running SequentialAgent: {self.name}")
        for agent in self.sub_agents:
            context = agent.run(context)
        return context
