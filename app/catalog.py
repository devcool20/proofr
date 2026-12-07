import argparse
import json
from pathlib import Path

from sqlalchemy import select

from app.config import ROOT, Settings
from app.db import StartupRow, database
from app.schemas import Startup


def import_catalog(factory, path: Path) -> int:
    records = [Startup.model_validate(item) for item in json.loads(path.read_text("utf-8"))]
    ids, domains, founders = set(), set(), set()
    for record in records:
        if record.id in ids or record.domain.lower() in domains:
            raise ValueError("Duplicate startup ID or domain")
        ids.add(record.id)
        domains.add(record.domain.lower())
        for founder in record.founders:
            identity = (record.domain.lower(), founder.name.casefold())
            if founder.id in founders or identity in founders:
                raise ValueError("Duplicate founder identity or ID")
            founders.update((founder.id, identity))
    with factory.begin() as session:
        for record in records:
            conflict = session.scalar(select(StartupRow).where(StartupRow.domain == record.domain))
            if conflict and conflict.id != record.id:
                raise ValueError("Domain already belongs to a different startup")
            session.merge(
                StartupRow(
                    id=record.id, domain=record.domain, payload=record.model_dump(mode="json")
                )
            )
    return len(records)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Validate and import the sourced startup catalog")
    parser.add_argument("--file", type=Path, default=ROOT / "data/startups.json")
    args = parser.parse_args()
    engine, factory = database(Settings().database_url)
    try:
        print(f"Imported {import_catalog(factory, args.file)} startups (idempotent upsert).")
    finally:
        engine.dispose()
