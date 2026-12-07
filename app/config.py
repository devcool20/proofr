from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="PROOFR_", env_file=".env", extra="ignore")
    database_url: str = "sqlite:///./runtime/proofr.db"
    ollama_url: str = "http://127.0.0.1:11434"
    ollama_model: str = "qwen3:0.6b"
    ai_enabled: bool = True
    ollama_timeout: float = 60
    send_mode: Literal["capture", "smtp"] = "capture"
    public_demo: bool = False
    test_recipient: str = ""
    smtp_host: str = ""
    smtp_port: int = Field(default=587, ge=1, le=65535)
    smtp_security: Literal["starttls", "ssl"] = "starttls"
    smtp_username: str = ""
    smtp_password: SecretStr = SecretStr("")
    smtp_from: str = ""
    smtp_timeout: float = Field(default=15, gt=0, le=60)
    sends_per_hour: int = Field(default=10, ge=1, le=100)
    generations_per_hour: int = Field(default=30, ge=1, le=100)


ROOT = Path(__file__).resolve().parent.parent
