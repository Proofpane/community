"""4.344's exchanges between the app and the workspace, each run with both real sides in one process (the integrating
session's ruling of 07:53 UTC on 2026-11-30, queue section 8, after the cold read's kind A): the app's own round
(ade/controller.py) calls the workspace's own handler (proofpane_workspace/controller.py) through a router standing for
the agent's route (agent.py) and nothing else, so that a rule one side holds about the other fails here when the other
side's code does not keep it. No stand-in."""

import asyncio
import json

import pytest

from conftest import signed_up
from proofpane_open import auth, store
from proofpane_open.ade import controller, workspace_client
from proofpane_workspace import controller as wsctl
from test_controller import T0, setup
from test_controller_workspace import _watch_chat, start, ws  # noqa: F401  (the real workspace, a fixture by name)
from test_talk_topics import note

ENDPOINT = "http://workspace.test"


@pytest.fixture
def user(client, monkeypatch):
    """An owner of the app whose controller is on, with nothing of a stand-in workspace installed."""
    monkeypatch.setenv("OPEN_EDITION_ADE", "local")
    monkeypatch.delenv("FLY_APP_NAME", raising=False)
    controller._TALK_SESSION.clear()
    controller._TALK_NO_ROUTE.clear()
    h = signed_up(client)
    u = auth.user(client.get("/api/auth/me", headers=h).json()["id"])
    setup(u)
    return u


def router(w):
    """The agent's talk route over the real workspace: its handler's answer, or its refusal as the agent gives it."""
    def call(endpoint, method, path, body=None, timeout=30):
        assert (method, path) == ("PUT", "/controller/talk"), (method, path)
        try:
            return w.controller.take_talk(body)
        except wsctl.ControllerError as e:
            raise workspace_client.WorkspaceCallError(400, str(e))
    return call


def talk(user, *texts, now=T0 + 1):
    return [controller.add_talk(user, t, now=now) for t in texts]


def round_(user, w, session=None):
    controller._talk_round(user["id"], ENDPOINT, router(w), session)


def held(w):
    return [m["text"] for m in (w.controller.record.get("talk") or {}).get("messages", [])]


def set_aside(w):
    """The workspace's record set aside for a fresh one, as a record whose MAC fails or a new volume leaves it."""
    w.controller.record = wsctl._fresh()
    w.controller._save()


# ---- talk (finding 1) -----------------------------------------------------------------------------------------------

def test_a_workspace_whose_record_was_set_aside_is_sent_the_owners_older_talk_again(user, ws):
    talk(user, "one", "two")
    round_(user, ws)
    assert held(ws) == ["one", "two"]
    set_aside(ws)
    talk(user, "three")                     # typed before the next round: the Manager's chat the same (none, here)
    round_(user, ws)
    round_(user, ws)
    assert held(ws) == ["one", "two", "three"]
    assert all(m["held"] for m in controller.talk_of(user)["talk"])


def test_a_message_removed_before_it_was_sent_leaves_a_gap_the_workspace_takes_past(user, ws):
    talk(user, "one", "two")
    round_(user, ws)
    talk(user, "three", "four")
    with store.connect() as db:
        n = db.execute("SELECT MAX(n) FROM ade_controller_talk WHERE user_id = ? AND text = 'three'",
                       (user["id"],)).fetchone()[0]
    controller.remove_talk(user, n)
    round_(user, ws)
    assert held(ws) == ["one", "two", "four"]
    assert ws.controller.record["talk"]["held"] == 4


def test_a_workspace_that_holds_more_than_the_app_believes_takes_only_what_it_lacks(user, ws):
    talk(user, "one", "two")
    round_(user, ws)
    with store.connect() as db:            # the app's own word lost, as a store put back from before the round
        db.execute("UPDATE ade_controller_talk SET held_at = NULL WHERE user_id = ?", (user["id"],))
    talk(user, "three")
    round_(user, ws)
    assert held(ws) == ["one", "two", "three"]
    assert all(m["held"] for m in controller.talk_of(user)["talk"])


# ---- topics: filed on the workspace, kept by the app, marked back in the mirror --------------------------------------

def mirror(user, w):
    """The app's own mirror, taken by the workspace's own handler (PUT /controller)."""
    with store.connect() as db:
        body = controller.mirror_body(db, user["id"])[0]
    return asyncio.run(w.controller.take(body))


def take_page(user, w):
    """The workspace's own record from its start, taken by the app's own take (GET /controller/record)."""
    return controller.take(user["id"], w.controller.page(0), now=T0 + 100)


def marked(w):
    return [r for r in w.controller._mirror()["requests"] if r.get("topic")]


def test_a_topic_the_manager_files_is_kept_by_the_app_and_comes_back_marked_for_its_withdrawal(user, ws, monkeypatch):
    _watch_chat(ws, monkeypatch)
    talk(user, "Ship the release notes.")
    round_(user, ws)
    mirror(user, ws)
    ws.controller.file_topic({"title": "Notes", "talk": [1]})
    assert take_page(user, ws)["taken"] == 1
    mirror(user, ws)
    (topic,) = marked(ws)
    assert topic["text"] == "Ship the release notes." and topic["topic"]["kind"] == "topic"
    assert topic["topic"]["by_press"] is False
    ws.controller.withdraw_topic({"topic": topic["id"]})
    take_page(user, ws)
    with store.connect() as db:
        row = db.execute("SELECT withdrawn_at FROM ade_controller_requests WHERE id = ?", (topic["id"],)).fetchone()
    assert row["withdrawn_at"] is not None


def test_the_checks_the_owners_page_keeps_reach_the_topics_plan_across_both_sides(user, ws, monkeypatch):
    """His page's checks joined at the app's take, carried by the mirror, and every one of them the plan's on the
    workspace: a plan choosing fewer is refused at the tool, one choosing all is taken."""
    _watch_chat(ws, monkeypatch)
    controller.set_repo_checks(user, "demo", [{"name": "tests", "command": "pytest -q"},
                                              {"name": "types", "command": "mypy ."}])
    talk(user, "Make the README say hello.\n\nIts first line is hello.")
    round_(user, ws)
    mirror(user, ws)
    ws.controller.file_topic({"title": "README", "talk": [1]})
    assert take_page(user, ws)["taken"] == 1
    mirror(user, ws)
    (topic,) = marked(ws)
    assert [c["name"] for c in topic["checks"]["commands"]] == ["tests", "types"]
    args = {"request": topic["id"], "title": "Hello README", "words": "Make the README say hello.",
            "acceptance": "Its first line is hello.", "repos": ["demo"]}
    with pytest.raises(wsctl.ControllerError) as e:
        ws.controller.plan_requirement(dict(args, checks=[1]))
    assert "add 2" in str(e.value)
    req = ws.controller.plan_requirement(dict(args, checks=[1, 2]))["requirement"]
    assert start(ws, req)["task"]                       # the checks his page kept when it was filed: its task starts


def test_a_topic_filed_with_no_checks_starts_where_his_press_attached_one(user, ws, monkeypatch):
    """The fixed list's A24, the page's i: a goal filed from his messages starts a task only where its plan chose
    checks, "those your page kept when it was filed, or those your press attached to it": in the default state, none
    on his page, a check his press attached reaches the plan, and its task starts in that repository."""
    _watch_chat(ws, monkeypatch)
    talk(user, "Make the README say hello.\n\nIts first line is hello.")
    round_(user, ws)
    mirror(user, ws)
    ws.controller.file_topic({"title": "README", "talk": [1]})
    take_page(user, ws)
    mirror(user, ws)
    (filed,) = marked(ws)
    assert filed["checks"] is None
    controller.attach_checks(user, filed["id"], [{"repo": "demo", "name": "tests", "command": "pytest -q"}])
    mirror(user, ws)
    (touched,) = marked(ws)
    assert touched["topic"]["by_press"] is True and [c["name"] for c in touched["checks"]["commands"]] == ["tests"]
    req = ws.controller.plan_requirement({"request": touched["id"], "title": "Hello README", "repos": ["demo"],
                                          "words": "Make the README say hello.", "checks": [1],
                                          "acceptance": "Its first line is hello."})["requirement"]
    assert start(ws, req)["task"]


def test_the_manager_cannot_supersede_a_goal_the_owners_press_made(user, ws, monkeypatch):
    """The cold read's finding 2, both sides: a supersession withdraws what it replaces, so the Manager's add_to_topic
    on a goal his press made is refused at the tool and, were a workspace to send it, at the app's take."""
    _watch_chat(ws, monkeypatch)
    pressed = controller.press_goal(user, note(user, "Words I typed elsewhere."))
    talk(user, "Ship the release notes.")
    round_(user, ws)
    mirror(user, ws)
    (goal,) = marked(ws)
    assert goal["id"] == pressed["id"] and goal["topic"]["by_press"] is True
    with pytest.raises(wsctl.ControllerError):
        ws.controller.add_to_topic({"topic": goal["id"], "title": "Notes", "talk": [1]})
    # a workspace from before this rule sends it anyway: the app keeps the owner's goal
    ws.controller._act("topic", title="Notes", talk=[1], words="Ship the release notes.", supersedes=goal["id"])
    assert take_page(user, ws)["refused"] == 1
    with store.connect() as db:
        row = db.execute("SELECT withdrawn_at FROM ade_controller_requests WHERE id = ?", (goal["id"],)).fetchone()
    assert row["withdrawn_at"] is None


def test_a_removed_messages_words_stay_in_the_workspaces_record_of_the_managers_acts(user, ws, monkeypatch):
    """Round 4's decision 2 (the ruling of 09:13 UTC on 2026-12-01): a removal lets the message go from the app and
    the workspace's talk, and the workspace's record of the Manager's acts keeps the words of the topic it filed from
    it, as the removal's line says (ManagerTalk.tsx's REMOVE_LINE)."""
    _watch_chat(ws, monkeypatch)
    talk(user, "Rotate the staging key.")
    round_(user, ws)
    mirror(user, ws)
    ws.controller.file_topic({"title": "Key", "talk": [1]})
    controller.remove_talk(user, 1)
    round_(user, ws, session="after")
    assert held(ws) == []                                               # gone from the workspace's talk
    assert controller.talk_of(user)["talk"][0]["text"] is None          # and from the app
    acts = [a for a in ws.controller.record["actions"] if a.get("kind") == "topic"]
    assert acts and acts[-1]["words"] == "Rotate the staging key."      # the record of its acts keeps them
    # and a record the workspace sets aside keeps them in the file it puts aside (the fixed list's C1): its signature
    # no longer holding, the next read takes a fresh one and moves the old one to controller-record.json.unread
    saved = json.loads(open(ws.controller.path, encoding="utf-8").read())
    open(ws.controller.path, "w", encoding="utf-8").write(json.dumps(dict(saved, mac="0" * 64)))
    assert not [a for a in ws.controller._load().get("actions", []) if a.get("kind") == "topic"]
    aside = json.loads(open(ws.controller.path + ".unread", encoding="utf-8").read())["record"]
    assert [a["words"] for a in aside["actions"] if a.get("kind") == "topic"][-1] == "Rotate the staging key."


def test_a_removal_leaves_the_words_in_each_plan_from_its_topic_and_in_a_record_set_aside_before_it(user, ws,
                                                                                                    monkeypatch):
    """Cold read 4's finding 6, the removal's i as it now reads: a plan from a topic filed from the message keeps the
    paragraphs it took for as long as the record stands; a record the workspace set aside before the removal reached
    it keeps the message itself."""
    _watch_chat(ws, monkeypatch)
    talk(user, "Rotate the staging key.")
    round_(user, ws)
    mirror(user, ws)
    ws.controller.file_topic({"title": "Key", "talk": [1]})
    take_page(user, ws)
    mirror(user, ws)
    (topic,) = marked(ws)
    rid = ws.controller.plan_requirement({"request": topic["id"], "title": "Rotate", "repos": ["demo"],
                                          "words": "Rotate the staging key."})["requirement"]
    # the record set aside before the removal reaches the workspace (its signature no longer holding)
    saved = json.loads(open(ws.controller.path, encoding="utf-8").read())
    open(ws.controller.path, "w", encoding="utf-8").write(json.dumps(dict(saved, mac="0" * 64)))
    ws.controller._load()
    aside = json.loads(open(ws.controller.path + ".unread", encoding="utf-8").read())["record"]
    controller.remove_talk(user, 1)
    round_(user, ws, session="after")
    assert held(ws) == []
    assert ws.controller.record["plans"][rid]["words"] == "Rotate the staging key."     # the plan keeps them
    assert [m["text"] for m in aside["talk"]["messages"]] == ["Rotate the staging key."]  # the set-aside record too


def test_a_topic_the_app_does_not_keep_never_shows_among_his_requests_and_the_briefs_course_is_taken(user, ws,
                                                                                                      monkeypatch):
    """The fixed list's A1: BRIEF's "A topic his app does not keep never shows among his requests: ask him about it."
    One paragraph of 3,000 wide characters is within a topic's 4,000 characters at the workspace, which files it, and
    past a request's 8,192 bytes as the Manager is given it at the app's take, which keeps nothing of it; after the
    sync no request of his holds it, and the course the brief names, a question put, is taken."""
    _watch_chat(ws, monkeypatch)
    words = chr(0x4E2D) * 3000
    talk(user, words)
    round_(user, ws)
    mirror(user, ws)
    assert ws.controller.file_topic({"title": "Wide", "talk": [1]})["topic"] == "filed"
    take_page(user, ws)
    with store.connect() as db:
        assert db.execute("SELECT COUNT(*) FROM ade_controller_requests WHERE user_id = ?",
                          (user["id"],)).fetchone()[0] == 0
    mirror(user, ws)
    assert marked(ws) == [] and all(r["text"] != words for r in ws.controller._mirror()["requests"])
    assert "A topic his app does not keep never shows among his requests: ask him about it." in wsctl.BRIEF
    assert ws.controller.ask_owner({"text": "The topic I filed from your message 1 is not among your requests."})[
        "question"]
