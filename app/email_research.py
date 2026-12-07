"""Publication is evidence of discovery, DNS is not mailbox verification. No SMTP."""

import argparse
import json
import re
import time
import unicodedata
from datetime import datetime, timezone

import dns.exception
import dns.resolver

from app.config import ROOT


def syntax_valid(address: str) -> bool:
    if len(address) > 254 or address.count("@") != 1:
        return False
    local, domain = address.rsplit("@", 1)
    return bool(
        local
        and len(local) <= 64
        and not local.startswith(".")
        and not local.endswith(".")
        and ".." not in address
        and re.fullmatch(r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+", local)
        and re.fullmatch(
            r"(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}",
            domain,
        )
    )


def patterns(founder, domain):
    name = unicodedata.normalize("NFKD", founder["name"]).encode("ascii", "ignore").decode().lower()
    parts = re.findall(r"[a-z]+", name)
    if not parts:
        return []
    guesses = [f"{parts[0]}@{domain}"]
    if len(parts) > 1:
        guesses.append(f"{parts[0]}.{parts[-1]}@{domain}")
    return [
        {
            "address": address,
            "kind": "pattern_guess",
            "source_url": None,
            "syntax_valid": syntax_valid(address),
            "mailbox_verified": False,
            "deliverability": "unknown",
            "domain_check": None,
            "note": "Name-derived pattern only. No evidence that this mailbox exists or belongs to this founder.",
        }
        for address in dict.fromkeys(guesses)
    ]


def check_domain(domain: str, resolver=None):
    resolver = resolver or dns.resolver.Resolver()
    resolver.lifetime = 4
    resolver.timeout = 2
    started = time.perf_counter()
    result = {
        "domain": domain,
        "checked_at": datetime.now(timezone.utc).isoformat(),
        "status": "unknown",
        "mx": [],
        "queries": 1,
        "mailbox_verified": False,
    }
    try:
        answers = resolver.resolve(domain, "MX")
        result["mx"] = sorted(str(answer.exchange).rstrip(".") for answer in answers)
        result["status"] = "null_mx" if any(str(a.exchange) == "." for a in answers) else "mx_found"
    except dns.resolver.NXDOMAIN:
        result["status"] = "domain_not_found"
    except dns.resolver.NoAnswer:
        result["status"] = "no_mx"
        # SMTP may use implicit MX via A/AAAA. Do not call no-MX domains invalid.
        for kind in ("A", "AAAA"):
            result["queries"] += 1
            try:
                resolver.resolve(domain, kind)
                result["status"] = "implicit_route_possible"
                break
            except (dns.exception.DNSException, OSError):
                continue
    except (dns.exception.DNSException, OSError):
        result["status"] = "unknown"
    result["elapsed_seconds"] = round(time.perf_counter() - started, 4)
    return result


def build_research(sources, catalog, resolver=None):
    startups = {s["id"]: s for s in catalog}
    checks, records = {}, []
    started = time.perf_counter()
    for item in sources["records"]:
        startup = startups[item["startup_id"]]
        founder = startup["founders"][0]
        candidates = item["addresses"] + patterns(founder, startup["domain"])
        deduped = {}
        for candidate in candidates:
            address = candidate["address"]
            if address in deduped:
                continue
            valid = syntax_valid(address)
            domain = address.rsplit("@", 1)[-1]
            if valid and domain not in checks:
                checks[domain] = check_domain(domain, resolver)
            deduped[address] = {
                **candidate,
                "syntax_valid": valid,
                "mailbox_verified": False,
                "deliverability": "unknown",
                "domain_check": checks.get(domain),
            }
        records.append(
            {
                "founder_id": founder["id"],
                "founder_name": founder["name"],
                **item,
                "candidates": list(deduped.values()),
                "publication_checked_on": sources["researched_on"],
            }
        )
    research_seconds = sources["research_elapsed_seconds"]
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "sample_size": len(records),
        "published_founder_count": sum(
            any(c["kind"] == "published_founder" for c in r["candidates"]) for r in records
        ),
        "published_general_only_count": sum(
            any(c["kind"] == "published_general" for c in r["candidates"])
            and not any(c["kind"] == "published_founder" for c in r["candidates"])
            for r in records
        ),
        "dns_domains_checked": len(checks),
        "dns_queries": sum(c["queries"] for c in checks.values()),
        "dns_elapsed_seconds": round(time.perf_counter() - started, 4),
        "research_elapsed_seconds": research_seconds,
        "research_timing_note": sources["research_timing_note"],
        "costs": {
            "sample_direct_cash_inr": 0,
            "direct_cash_per_1000_inr": 0,
            "cash_excludes": [
                "existing laptop",
                "internet",
                "electricity",
                "human review",
                "search-tool infrastructure supplied by coding environment",
            ],
            "agent_research_hours_per_1000_linear_projection": round(
                research_seconds / len(records) * 1000 / 3600, 2
            ),
            "manual_review_minutes_per_founder_assumption": [3, 6],
            "manual_review_hours_per_1000_assumption": [50, 100],
            "labour_formula": "50 to 100 hours multiplied by your hourly labour rate; assumption, not measured human time",
            "projection_warning": "Tiny, non-random sample; linear extrapolation is illustrative. Published-address yield and API/search quotas may change. No paid verifier was used.",
        },
        "records": records,
    }


def lookup_research(founder, startup):
    path = ROOT / "data/email_research.json"
    if path.exists():
        report = json.loads(path.read_text("utf-8"))
        for record in report["records"]:
            if record["founder_id"] == founder["id"]:
                return {**record, "status": "researched", "sending_enabled": False}
    return {
        "founder_id": founder["id"],
        "status": "not_researched",
        "candidates": patterns(founder, startup["domain"]),
        "note": "No publication or DNS research recorded for this founder. Patterns are unverified guesses.",
        "sending_enabled": False,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description="Refresh DNS-only checks for the 10-founder research sample; sends no email"
    )
    parser.parse_args()
    sources = json.loads((ROOT / "data/email_sources.json").read_text("utf-8"))
    catalog = json.loads((ROOT / "data/startups.json").read_text("utf-8"))
    report = build_research(sources, catalog)
    (ROOT / "data/email_research.json").write_text(
        json.dumps(report, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps({k: v for k, v in report.items() if k != "records"}, indent=2))
