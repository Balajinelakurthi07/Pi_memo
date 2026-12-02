from __future__ import annotations

import os
import shlex
from pathlib import Path
from typing import Any

try:
    from harbor.agents.installed.base import BaseInstalledAgent, ExecInput
except ImportError:
    # Fallback stubs when Harbor SDK is not installed in the local Python environment
    class ExecInput:  # type: ignore[no-redef]
        def __init__(self, command: str, env: dict[str, str] | None = None) -> None:
            self.command = command
            self.env = env or {}

    class BaseInstalledAgent:  # type: ignore[no-redef]
        def __init__(self, *args: Any, **kwargs: Any) -> None:
            pass


class PiMemoAgent(BaseInstalledAgent):
    """Harbor custom agent adapter for the Pi-Memo coding agent harness."""

    @staticmethod
    def name() -> str:
        return "pi-memo"

    def version(self) -> str:
        return "1.0.0"

    @property
    def _install_agent_template_path(self) -> Path:
        return Path(__file__)

    async def install(self, environment: Any) -> None:
        """Install Node.js (if needed) and build Pi-Memo inside the Harbor container."""
        install_cmd = " && ".join(
            [
                "if ! command -v node >/dev/null 2>&1; then apt-get update && apt-get install -y nodejs npm; fi",
                "mkdir -p /opt/pi-memo",
                "cd /opt/pi-memo",
                "npm ci --omit=dev || npm install",
                "npm run build",
                "npm link",
            ]
        )
        await environment.exec(install_cmd)

    def create_run_agent_commands(self, instruction: str) -> list[ExecInput]:
        """Build the command invocation for running Pi-Memo inside a Harbor task."""
        provider = os.environ.get("PI_MEMO_PROVIDER") or getattr(self, "provider", None) or "google"
        model = os.environ.get("PI_MEMO_MODEL") or getattr(self, "model_name", None) or "gemini-flash-latest"
        mode = getattr(self, "mode", None) or "full"
        workspace = getattr(self, "workspace_dir", None) or "/app"

        env: dict[str, str] = {}
        gemini_key = os.environ.get("GEMINI_API_KEY")
        if gemini_key:
            env["GEMINI_API_KEY"] = gemini_key
        ollama_url = os.environ.get("OLLAMA_BASE_URL")
        if ollama_url:
            env["OLLAMA_BASE_URL"] = ollama_url

        cmd = (
            f"pi-memo "
            f"--dir {shlex.quote(workspace)} "
            f"--provider {shlex.quote(provider)} "
            f"--model {shlex.quote(model)} "
            f"--mode {shlex.quote(mode)} "
            f"--prompt {shlex.quote(instruction)} "
            f"--json"
        )
        return [ExecInput(command=cmd, env=env)]
