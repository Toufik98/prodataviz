"""The documentation of the API is under /api/, the only path the public address sends to it."""
import re


def test_page_reads_the_description_next_to_it(api):
    page = api.get("/docs")
    assert page.status_code == 200
    url = re.search(r"url: '([^']+)'", page.text).group(1)
    assert url == "openapi.json"  # relative: right with and without the public prefix


def test_a_slash_at_the_end_leads_to_the_page(api):
    answer = api.get("/docs/")
    assert answer.headers["location"] == "../docs"  # relative too, for the same reason
    assert api.get("/docs/", follow_redirects=True).status_code == 200


def test_description(api):
    description = api.get("/openapi.json").json()
    assert "/api/domaines" in description["paths"]
    assert not {"/api/docs", "/api/openapi.json"} & set(description["paths"])
    assert description["servers"] == [{"url": ".."}]  # from /…/api/openapi.json, so /…/ in public too


def test_first_addresses_still_answer(api):
    for path in ("docs", "redoc", "openapi.json"):
        assert api.get(str(api.base_url.join("/")) + path).status_code == 200, path
