#!/usr/bin/env python3
"""Regression checks for component-specific phase target versions."""

import json
from pathlib import Path


DOCS = Path(__file__).parent
CATALOG = DOCS / "release-catalog.json"


def main() -> None:
    catalog = json.loads(CATALOG.read_text(encoding="utf-8"))
    builds = catalog["builds"]
    patch = builds["9.1.2.0100"]["components"]

    assert patch["vcenter"] == "9.1.2.0100"
    assert patch["esx"] == "9.1.2.0100"
    assert patch["nsx"] == "9.1.2.0"

    planner_pages = []
    for page in DOCS.glob("*.html"):
        text = page.read_text(encoding="utf-8")
        if "function generateUpgradePlan(keepStepIndex)" in text or "async function generateUpgradePlan(keepStepIndex)" in text:
            planner_pages.append(page)
            assert "async function generateUpgradePlan(keepStepIndex)" in text, (
                f"{page.name}: plan generation must wait for release-catalog.json"
            )
            if "Upgrade NSX Local Managers" in text or "NSX Local Manager Upgrade" in text:
                assert "releaseTargetMap('nsx')" in text, (
                    f"{page.name}: NSX phase targets must come from the release catalog"
                )
            function_start = text.index("async function generateUpgradePlan(keepStepIndex)")
            function_body = text[function_start:function_start + 180]
            assert "await _ensureReleaseCatalog();" in function_body, (
                f"{page.name}: catalog must load before phase target resolution"
            )

    assert planner_pages, "No planner pages were found"
    print(f"validated {len(planner_pages)} planner pages and the 9.1.2.0100 component mappings")


if __name__ == "__main__":
    main()
