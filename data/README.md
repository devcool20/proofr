# Startup research sample

Researched on **7 December 2026** using public company profiles reached from the [YC India directory](https://www.ycombinator.com/companies/location/india). Individual provenance links are stored inside `startups.json`, alongside the fields each source supports. These are manually curated research records, not fictional seed companies or a bulk-scraped database.

## Selection

The editorial shortlist favours product businesses with software workflows an early-career engineer could learn from: SaaS, financial tools, education, health, marketplaces, logistics, climate and property technology. We selected 25 India-listed companies whose public profiles identify at least one founder and provide enough product information to support future matching. Selection is our judgment, not a claim that these companies are hiring or that the applicant personally endorsed every company.

We paraphrased descriptions and founder background, recorded only a small factual subset and linked back to sources. We did not sign in, bypass access restrictions, use private profiles, scrape LinkedIn, or build an automated harvesting pipeline. Future sources must be checked for permitted usage before automated collection; public accessibility alone does not establish reuse rights.

## Structure and quality

- Company IDs come from the public profile slug; company domains are taken from linked websites. Domains identify companies, not verified mail infrastructure.
- Each company has one representative founder, not necessarily every co-founder. Founder IDs combine company and person, allowing the same individual to found different businesses.
- `evidence.supports` names the fields supported by the linked page; `checked_on` is the research date, not the date the founder worked somewhere or last updated their profile.
- `selection_reason`, `sector` and `tags` are our editorial annotations. Tags describe the product domain, not an inferred engineering stack. Locations are directory locations, not claims about founder residence.
- Unknown education, employer history and biographies remain empty. Past employment and education are historical, self-reported profile facts, not independently authenticated credentials.
- Domain and ID duplicates, repeated founder IDs and duplicate names within a company are rejected before import. Imports are transactional and repeatable.

## Limitations

All 25 records come from one accelerator ecosystem, so this is not representative of all Indian startups. Company listings and linked domains can become stale; check sources before outreach. Phase two adds a separate ten-founder investigation in `email_sources.json` and its DNS snapshot in `email_research.json`. The sample separates published founder addresses, general inboxes and generated patterns. Publication and MX evidence do not establish mailbox ownership or deliverability. No founders have been emailed. See [phase-two methodology](../docs/phase-two.md).
