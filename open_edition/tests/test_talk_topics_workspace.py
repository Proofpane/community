"""The owner's talk and the topics filed from it, the workspace's side (proofpane_workspace/controller.py; 4.343's
design, phase H2a): talk taken from the app's route and given to the Manager's chat marked as his words, the three
topic tools and what each refuses, a topic's plan and its tasks' starts, the names read_tree gives cut and marked,
the managers' chats with messaging from other sessions refused and auto memory off, and no text a session wrote in
any carrier into a manager's context. The app's side is test_talk_topics.py."""

import asyncio
import hashlib
import json
import os
import re
import subprocess

import pytest

from proofpane_workspace import chat as chatmod, controller as ctl
from test_controller_managers_workspace import call, managed, taken
from test_controller_workspace import (  # noqa: F401  (fixtures by name)
    NOW, REQUEST, _primed, _watch_chat, mirror, on, packet, page, plan, refused, request, start, take, uid, ws)

DEMO = {"commands": [{"id": 1, "repo": "demo", "name": "tests", "command": "pytest -q"}], "protected": []}


def message(n, text, at=NOW - 60):
    return {"n": n, "at": at, "text": text, "digest": hashlib.sha256(text.encode("utf-8")).hexdigest()}


def send_talk(w, *messages, removed=(), since=0):
    return w.controller.take_talk({"since": since, "talk": list(messages), "removed": list(removed)})


def a_topic(text=REQUEST, n=1, checks=None, kind="topic", by_press=False, talk=(1,), page_ids=None):
    r = request(text, n=n, checks=checks)
    r["topic"] = {"kind": kind, "by_press": by_press, "talk": list(talk),
                  "page": list(page_ids if page_ids is not None else [c["id"] for c in (checks or {}).get("commands",
                                                                                                         [])])}
    return r


def test_every_tool_the_brief_names_is_one_the_manager_has_and_its_courses_are_tools():
    """Kind W (cold read 2's findings 2, 6 and 7; the W list): every tool the brief names is one of the Manager's tools,
    so no sentence there names an act this build lacks; and the course it gives for a topic his app does not keep,
    asking him, is a tool it has."""
    assert "ask him about it" in ctl.BRIEF and "ask_owner" in ctl.TOOLS
    for word in re.findall(r"\b(?:file_topic|add_to_topic|withdraw_topic|ask_owner|plan_requirement|start_task|"
                           r"stop_task|continue_task|read_tree)\b", ctl.BRIEF):
        assert word in ctl.TOOLS, word


def test_talk_is_taken_above_what_is_held_and_answered_with_the_highest_held(ws):
    assert send_talk(ws, message(1, "one"), message(2, "two")) == {"held": 2, "removed": []}
    assert send_talk(ws, message(1, "one again"), message(3, "three")) == {"held": 3, "removed": []}
    assert [m["text"] for m in ws.controller.record["talk"]["messages"]] == ["one", "two", "three"]
    assert page(ws)["talk_held"] == 3


def test_a_fresh_records_page_keeps_the_contracts_keys_until_talk_comes(ws):
    assert "talk_held" not in page(ws)
    send_talk(ws, message(1, "one"))
    assert page(ws)["talk_held"] == 1


@pytest.mark.parametrize("bad", [
    {"n": 1, "at": NOW, "text": "one", "digest": "0" * 64},
    {"n": 0, "at": NOW, "text": "one", "digest": hashlib.sha256(b"one").hexdigest()},
    {"n": 1, "at": NOW, "text": "x" * (ctl.TALK_MAX + 1), "digest": hashlib.sha256(b"x" * (ctl.TALK_MAX + 1)).hexdigest()},
])
def test_a_message_out_of_its_form_is_refused_and_nothing_taken(ws, bad):
    assert refused(send_talk, ws, bad)
    assert "talk" not in ws.controller.record


def test_a_removal_lets_its_message_go_and_is_answered(ws):
    send_talk(ws, message(1, "one"), message(2, "two"))
    assert send_talk(ws, removed=[1]) == {"held": 2, "removed": [1]}
    assert [m["n"] for m in ws.controller.record["talk"]["messages"]] == [2]


def test_the_record_keeps_the_newest_talk_within_its_bound(ws):
    big = "y" * 4000
    send_talk(ws, *[message(n, big) for n in range(1, 200)])
    kept = ws.controller.record["talk"]["messages"]
    assert kept[-1]["n"] == 199 and kept[0]["n"] > 1
    assert sum(len(m["text"]) + 128 for m in kept) <= ctl.TALK_KEPT


def test_a_record_from_before_talk_is_sound_and_a_spoiled_talk_is_not(ws):
    record = json.loads(json.dumps(ws.controller.record))
    assert ctl._sound(record)
    assert ctl._sound(dict(record, talk={"held": 1, "given": 0, "messages": [message(1, "one")]}))
    assert not ctl._sound(dict(record, talk={"held": "1", "given": 0, "messages": []}))
    assert not ctl._sound(dict(record, talk={"held": 1, "given": 0, "messages": [{"n": 1}]}))


def test_the_courses_the_topic_tools_refusals_name_work(ws):
    """Kind W: each course a topic tool's refusal names is taken and works: a message the workspace does not hold,
    name newer talk, or ask the owner (the fixed list's A6); words past a request's characters, more topics of fewer
    messages, here three messages of nearly a request's characters each, past two topics' worth (A7)."""
    on(ws)
    send_talk(ws, message(1, "Old words."), message(2, "Make the README say hello."))
    missing = refused(ws.controller.file_topic, {"title": "t", "talk": [7]})
    assert "Name newer talk, or ask the owner" in missing
    assert ws.controller.file_topic({"title": "t", "talk": [2]})["topic"] == "filed"
    assert ws.controller.ask_owner({"text": "Which message did you mean?"})["question"]
    long_a, long_b, long_c = ("a" * (ctl.TALK_MAX - 10), "b" * (ctl.TALK_MAX - 10), "c" * (ctl.TALK_MAX - 10))
    send_talk(ws, message(3, long_a + "\n\n" + long_b[:8]), message(4, long_b), message(5, long_c), since=2)
    for named in ([3, 4, 5], [3, 4], [4, 5]):
        assert "file them as more topics, fewer messages to each" in refused(
            ws.controller.file_topic, {"title": "t", "talk": named})
    for n in (3, 4, 5):                                              # one message to a topic: each fits
        assert ws.controller.file_topic({"title": f"part {n}", "talk": [n]})["topic"] == "filed"


def test_a_new_request_given_to_the_chat_says_whether_it_is_a_topic_and_whose(ws, monkeypatch):
    """Kind M at the workspace: NEW_FROM_OWNER's requests carry the mark the packet's carry; and the brief, inside the
    design's 3,000 bytes, names the three words the code gives. A workspace from before the mark takes a request's six
    known keys and drops the rest (_request at d6c546d46), as this one drops a key it does not know."""
    b64, digest = packet()
    filed, touched = a_topic("Filed.", n=1), a_topic("Touched.", n=2, by_press=True)
    pressed, goal = a_topic("Pressed.", n=3, kind="pressed", by_press=True), request("A goal.", n=4)
    m = on(ws, packet_b64=b64, packet_digest=digest, requests=[filed, touched, pressed, goal])
    made, _, sent = _watch_chat(ws, monkeypatch)
    _primed(ws, dict(m, requests=[]))
    asyncio.run(ws.controller.keep_chat())
    (text,) = sent
    given = json.loads(text.split(ctl.NEW_FROM_OWNER + "\n", 1)[1].split("\n\n")[0])
    assert {r["text"]: r.get("topic") for r in given["requests"]} == {"Filed.": "filed", "Touched.": "touched",
                                                                      "Pressed.": "pressed", "A goal.": None}
    assert len(ctl.BRIEF.encode("utf-8")) <= 3000
    assert all(f'\\"{w}\\"' in json.dumps(ctl.BRIEF) for w in ("filed", "touched", "pressed"))
    assert "extra" not in ctl._request(dict(request("x"), extra=1), "requests[0]")


def test_the_topic_gate_holds_topics_filed_or_touched_and_never_a_goal_his_press_made(ws):
    """Round 4's decision 1 (the ruling of 09:13 UTC on 2026-12-01; the fixed list's D1): in the default state, no
    checks on his page, a goal from the goal box and a goal his press made start their tasks anywhere their plan
    reaches, his attach on a pressed goal included; a topic filed or touched, and a mark that cannot be read, start
    only where their plan chose checks."""
    goal = request("A goal.", n=1)
    pressed = a_topic("Pressed.", n=2, kind="pressed", by_press=True)
    filed = a_topic("Filed.", n=3)
    touched = a_topic("Touched.", n=4, by_press=True)
    unreadable = dict(request("Unreadable.", n=5), topic={"kind": None, "by_press": False, "talk": [], "page": []})
    m = on(ws, cap=10, requests=[goal, pressed, filed, touched, unreadable])
    for r in (goal, pressed):
        assert start(ws, plan(ws, m, request=r["id"], words=r["text"], acceptance=None))["task"]
    for r in (filed, touched, unreadable):
        assert refused(start, ws, plan(ws, m, request=r["id"], words=r["text"], acceptance=None)) == ctl.TOPIC_NO_CHECKS


def test_add_to_topic_takes_each_overruled_message_once_as_the_apps_take_does(ws):
    """The fixed list's D16: the app's take refuses a repeated overruled number; the tool refuses it first."""
    mine = a_topic("Mine.", n=1)
    on(ws, requests=[mine])
    send_talk(ws, message(1, "Mine."), message(2, "And more."))
    assert "each once" in refused(ws.controller.add_to_topic, {"topic": mine["id"], "title": "t", "talk": [1, 2],
                                                               "overrules": [1, 1]})
    assert ws.controller.add_to_topic({"topic": mine["id"], "title": "t", "talk": [1, 2],
                                       "overrules": [1]})["topic"] == "filed"
    # and its bound said (cold read 4's finding 9): 51 different numbers are refused in words that name the 50
    said = refused(ws.controller.add_to_topic, {"topic": mine["id"], "title": "t", "talk": [1, 2],
                                                "overrules": list(range(1, 52))})
    assert "at most 50 message numbers, each once" in said


def test_the_topic_tools_count_among_the_days_lines_as_the_app_counts_them(ws, monkeypatch):
    """Cold read 4's finding 7: the app counts a topic and a withdrawal among the day's other lines (RECORD_KINDS), so
    the workspace does too, and refuses the tool past them rather than answer "filed" for a take that refuses it."""
    mine = a_topic("Mine.", n=1)
    on(ws, requests=[mine])
    send_talk(ws, message(1, "One."), message(2, "Two."), message(3, "Three."))
    monkeypatch.setattr(ctl, "LINES_A_DAY", 3)
    assert ws.controller.file_topic({"title": "one", "talk": [1]})["topic"] == "filed"        # a topic: one line
    assert ws.controller.file_topic({"title": "two", "talk": [2]})["topic"] == "filed"        # two
    assert ws.controller.withdraw_topic({"topic": mine["id"]})["topic"] == "withdrawn"        # a withdrawal: three
    assert "as much as the app takes in a day" in refused(ws.controller.file_topic, {"title": "three", "talk": [3]})


# ---- talk in the Manager chat's next message --------------------------------------------------------------------------

def test_new_talk_goes_in_the_chats_next_message_marked_as_his_words_and_counts_given_once_sent(ws, monkeypatch):
    b64, digest = packet()
    m = on(ws, packet_b64=b64, packet_digest=digest)
    made, _, sent = _watch_chat(ws, monkeypatch)
    _primed(ws, m)
    send_talk(ws, message(1, "Make the README say hello."), message(2, "And a licence."))
    asyncio.run(ws.controller.keep_chat())
    (text,) = sent
    assert ctl.NEW_TALK in text
    given = json.loads(text.split(ctl.NEW_TALK + "\n", 1)[1])
    assert given["by"] == "owner" and [t["n"] for t in given["talk"]] == [1, 2] and given["more"] == 0
    assert ws.controller.record["talk"]["given"] == 2
    asyncio.run(ws.controller.keep_chat())
    assert len(sent) == 1                           # given once


def test_the_newest_talk_is_always_given_cut_and_marked_and_the_older_counted(ws):
    """The cold read's finding 8, the code's by the ruling of 07:53 UTC on 2026-11-30 (section 2.7): the newest first
    while they fit, given newest last; the newest given even past what is left, cut there and marked cut."""
    from types import SimpleNamespace
    on(ws)
    send_talk(ws, message(1, "a" * 1000), message(2, "b" * 1000), message(3, "c" * 1000))
    text, sent, *_ = ws.controller._next_message(SimpleNamespace(send_most=4096))       # 3,072 bytes for its parts
    given = json.loads(text.split(ctl.NEW_TALK + "\n", 1)[1])
    assert [t["n"] for t in given["talk"]] == [2, 3] and given["more"] == 1          # the oldest held, counted
    assert [p["n"] for p in sent if p["kind"] == "talk"] == [2, 3]
    assert not any(t.get("cut") for t in given["talk"])
    text, sent, *_ = ws.controller._next_message(SimpleNamespace(send_most=1024 + 900))
    given = json.loads(text.split(ctl.NEW_TALK + "\n", 1)[1])
    (newest,) = given["talk"]
    assert newest["n"] == 3 and newest["cut"] is True and 0 < len(newest["text"]) < 1000 and given["more"] == 2
    assert len(json.dumps(newest, ensure_ascii=False).encode("utf-8")) + 2 <= 900


def test_a_topics_task_refused_in_a_repository_without_checks_takes_the_course_its_refusal_names(ws):
    """Kind W: TOPIC_NO_CHECKS names a course, start its tasks in a repository its plan chose checks in, and that
    course works (cold read 2's finding 2: the course it named before could not be taken)."""
    topic = a_topic(checks=DEMO)
    m = on(ws, requests=[topic])
    req = plan(ws, m, request=topic["id"], repos=["demo", "other"], checks=[1])
    assert refused(start, ws, req, repo="other") == ctl.TOPIC_NO_CHECKS
    assert "start it in one the plan chose checks in" in ctl.TOPIC_NO_CHECKS
    assert start(ws, req, repo="demo")["task"]                          # the course named, taken: it starts


def test_a_topic_filed_with_no_checks_on_his_page_takes_its_refusals_course_to_the_owner(ws):
    """The fixed list's A2: in the default state, no checks on his page, a topic filed and planned starts nowhere; the
    course its refusal names where the topic has none, ask the owner, is taken, and his goal from the goal box, planned
    from, starts."""
    topic = a_topic()
    m = on(ws, requests=[topic])
    req = plan(ws, m, request=topic["id"])
    assert refused(start, ws, req) == ctl.TOPIC_NO_CHECKS
    assert "where it has none, ask the owner, whose goal from the goal box starts" in ctl.TOPIC_NO_CHECKS
    assert ws.controller.ask_owner({"text": "Send the README change as a goal?"})["question"]
    goal = request(n=2)                                                # his words, now from the goal box
    m = dict(m, version=2, requests=[topic, goal])
    take(ws, m)
    assert start(ws, plan(ws, m, request=goal["id"]))["task"]


def test_a_touched_topic_planned_away_from_its_checks_takes_the_course_its_refusal_names(ws):
    """The fixed list's A4: a topic his press touched, its check in demo, planned over another repository alone, starts
    nowhere; the course its refusal names where the plan chose none, the topic planned again over a repository its
    checks are in, is taken and starts there."""
    touched = a_topic(checks=DEMO, by_press=True, page_ids=[])
    m = on(ws, requests=[touched])
    away = plan(ws, m, request=touched["id"], repos=["other"])
    assert refused(start, ws, away, repo="other") == ctl.TOPIC_NO_CHECKS
    assert "where the plan chose none, plan the topic again over a repository its checks are in" in ctl.TOPIC_NO_CHECKS
    again = plan(ws, m, request=touched["id"], repos=["demo"], checks=[1])
    assert start(ws, again, repo="demo")["task"]


def test_talk_is_not_counted_given_when_the_send_fails(ws, monkeypatch):
    b64, digest = packet()
    m = on(ws, packet_b64=b64, packet_digest=digest)
    _watch_chat(ws, monkeypatch)
    _primed(ws, m)

    async def fails(sid, text):
        raise chatmod.ChatError("not now")
    monkeypatch.setattr(ws, "chat_send", fails)
    send_talk(ws, message(1, "hello"))
    asyncio.run(ws.controller.keep_chat())
    assert ws.controller.record["talk"]["given"] == 0


# ---- the topic tools ---------------------------------------------------------------------------------------------------

def test_file_topic_records_a_topic_from_held_talk_whole_or_in_whole_paragraphs(ws):
    on(ws)
    send_talk(ws, message(1, "First paragraph.\n\nSecond paragraph."), message(2, "Another."))
    ws.controller.file_topic({"title": "Two", "talk": [2, 1]})
    ws.controller.file_topic({"title": "One", "talk": [1], "words": "Second paragraph."})
    first, second = [a for a in page(ws)["actions"] if a["kind"] == "topic"]
    assert first["talk"] == [1, 2] and first["words"] == "First paragraph.\n\nSecond paragraph.\n\nAnother."
    assert second["words"] == "Second paragraph." and second["title"] == "One"


@pytest.mark.parametrize("args, said", [
    ({"title": "x", "talk": [9]}, "Message 9 is not one the workspace holds"),
    ({"title": "x", "talk": [1], "words": "Second para"}, "not whole paragraphs"),
    ({"title": "x", "talk": []}, "a list of 1 to 50"),
    ({"title": "x", "talk": [1, 1]}, "a list of 1 to 50"),
])
def test_file_topic_refuses_talk_it_does_not_hold_and_words_not_whole(ws, args, said):
    on(ws)
    send_talk(ws, message(1, "First paragraph.\n\nSecond paragraph."))
    assert said in refused(ws.controller.file_topic, args)
    assert not [a for a in page(ws)["actions"] if a["kind"] == "topic"]


def test_add_to_topic_supersedes_a_topic_of_the_owners_and_nothing_else(ws):
    topic = a_topic("Make the README say hello.")
    on(ws, requests=[topic, request("A goal from the box.", n=2)])
    send_talk(ws, message(1, "Make the README say hello."), message(2, "Also say goodbye."))
    ws.controller.add_to_topic({"topic": topic["id"], "title": "README", "talk": [1, 2], "overrules": [1]})
    (action,) = [a for a in page(ws)["actions"] if a["kind"] == "topic"]
    assert action["supersedes"] == topic["id"] and action["overrules"] == [1]
    goal = ws.controller.record["mirror"]["requests"][1]["id"]
    assert "not a topic of the owner's" in refused(ws.controller.add_to_topic, {"topic": goal, "title": "x",
                                                                                "talk": [1]})


def test_withdraw_topic_withdraws_a_topic_the_manager_filed_and_never_one_the_owner_touched(ws):
    """Open finding 10, the workspace's half: a topic his press touched or made, and a goal from the goal box, are his;
    a topic a plan came from is not withdrawn."""
    mine = a_topic("Mine.", n=1)
    touched = a_topic("Touched.", n=2, by_press=True)
    pressed = a_topic("Pressed.", n=3, kind="pressed", by_press=True)
    goal = request("A goal.", n=4)
    planned_topic = a_topic(REQUEST, n=5)
    m = on(ws, requests=[mine, touched, pressed, goal, planned_topic])
    assert ws.controller.withdraw_topic({"topic": mine["id"]})["topic"] == "withdrawn"
    for r in (touched, pressed):
        assert "his to withdraw" in refused(ws.controller.withdraw_topic, {"topic": r["id"]})
    assert "not a topic of the owner's" in refused(ws.controller.withdraw_topic, {"topic": goal["id"]})
    plan(ws, m, request=planned_topic["id"])
    assert "was planned from that topic" in refused(ws.controller.withdraw_topic, {"topic": planned_topic["id"]})


# ---- a topic's plan and its tasks' starts ----------------------------------------------------------------------------

def test_add_to_topic_never_supersedes_what_the_owners_press_made_or_touched(ws):
    """The cold read's finding 2, the workspace's half: a supersession withdraws what it replaces, so add_to_topic
    holds withdraw_topic's rule; a topic the Manager filed it may add to."""
    mine = a_topic("Mine.", n=1)
    touched = a_topic("Touched.", n=2, by_press=True)
    pressed = a_topic("Pressed.", n=3, kind="pressed", by_press=True)
    on(ws, requests=[mine, touched, pressed])
    send_talk(ws, message(1, "Mine."), message(2, "And more."))
    for r in (touched, pressed):
        assert "his alone to change" in refused(ws.controller.add_to_topic, {"topic": r["id"], "title": "t",
                                                                             "talk": [1, 2]})
    assert ws.controller.add_to_topic({"topic": mine["id"], "title": "t", "talk": [1, 2]})["topic"] == "filed"


def test_a_topics_plan_must_take_every_check_the_page_gave_it(ws):
    """Open finding 9, at the tool call."""
    checks = {"commands": [{"id": 1, "repo": "demo", "name": "tests", "command": "pytest -q"},
                           {"id": 2, "repo": "demo", "name": "types", "command": "mypy ."},
                           {"id": 3, "repo": "demo", "name": "lint", "command": "ruff ."}], "protected": []}
    topic = a_topic(checks=checks, page_ids=[1, 2])
    m = on(ws, requests=[topic])
    assert "add 2" in refused(plan, ws, m, checks=[1])
    assert plan(ws, m, checks=[1, 2])
    assert plan(ws, m, checks=[1, 2, 3])


def test_a_topics_task_in_a_repository_with_no_checks_set_is_refused_at_its_start(ws):
    """Open finding 8: before H4 no topic's task starts in a repository where its plan chose none of its checks; one
    where it chose some starts; a goal from the goal box starts as before."""
    topic = a_topic(checks=DEMO)
    bare = a_topic(n=2)
    goal = request(n=3)
    m = on(ws, requests=[topic, bare, goal])
    checked_req = plan(ws, m, request=topic["id"], repos=["demo", "other"], checks=[1])
    assert refused(start, ws, checked_req, repo="other") == ctl.TOPIC_NO_CHECKS
    assert start(ws, checked_req, repo="demo")["task"]
    assert refused(start, ws, plan(ws, m, request=bare["id"])) == ctl.TOPIC_NO_CHECKS
    assert start(ws, plan(ws, m, request=goal["id"]))["task"]


def test_a_topics_plan_keeps_its_mark_once_the_side_no_longer_holds_the_request(ws):
    topic = a_topic(n=1)
    m = on(ws, requests=[topic])
    req = plan(ws, m, request=topic["id"])
    take(ws, dict(m, version=2, requests=[request("Another.", n=2)]))
    assert refused(start, ws, req) == ctl.TOPIC_NO_CHECKS


def test_an_attempts_start_of_a_topics_task_with_no_checks_set_is_refused_too(ws):
    """And the course its words name to an attempt, which has no ask_owner and plans nothing (the fixed list's A3): its
    end with needs_owner and a note, taken."""
    m, rid = managed(ws, requests=[a_topic()])
    attempt = taken(ws, rid)
    text, is_refusal = call(ws, attempt, "start_task", {"repo": "demo", "task": "Edit README.md."})
    assert is_refusal and text == ctl.TOPIC_NO_CHECKS_ATTEMPT
    assert ctl.ATTEMPT_TO_OWNER in text and "ask_owner" not in ctl.ATTEMPT_TOOLS and "ask the owner" not in text
    got, is_refusal = call(ws, attempt, "end_attempt", {"outcome": "needs_owner",
                                                        "note": "Its plan chose no checks in demo."})
    assert (got, is_refusal) == ({"attempt": attempt["id"], "ended": "needs_owner"}, False)


def test_an_unreadable_mark_is_no_topic_to_the_tools_and_no_proof_of_checks_for_a_start(ws):
    two = {"commands": [{"id": 1, "repo": "demo", "name": "tests", "command": "pytest -q"},
                        {"id": 2, "repo": "demo", "name": "types", "command": "mypy ."}], "protected": []}
    r = request(n=1, checks=two)
    r["topic"] = {"kind": "something", "by_press": "no"}
    m = on(ws, requests=[r])
    assert ws.controller.record["mirror"]["requests"][0]["topic"]["kind"] is None
    assert "not a topic of the owner's" in refused(ws.controller.withdraw_topic, {"topic": r["id"]})
    assert "add 2" in refused(plan, ws, m, checks=[1])         # no proof of which came from the page: all of them


# ---- names in their own field, cut and marked -------------------------------------------------------------------------

def test_a_name_past_300_bytes_is_given_cut_and_marked_in_its_own_field(ws, monkeypatch):
    """Open findings 13 and 18: read_tree gives a session's file names only in their own field, cut at a character's
    edge to 300 bytes and marked cut, this module's own mark."""
    m = on(ws)
    start(ws, plan(ws, m))
    long_name = "dir/" + "é" * 200 + ".md"
    seen = {"commits": ["a" * 40], "more_commits": 0, "files": ["notes.md", long_name], "more_files": 0}
    monkeypatch.setattr(ws, "observed", lambda sid, head: seen)
    from proofpane_workspace import workspace as w
    monkeypatch.setattr(w, "git", lambda *a, **k: (0, "a" * 40 + "\n"))
    [task] = ws.controller.read_tree()["requirements"][0]["tasks"]
    short, cut = task["files"]
    assert short == {"text": "notes.md", "named_by": "model"}
    assert cut["cut"] is True and len(cut["text"].encode("utf-8")) <= 300
    assert long_name.startswith(cut["text"][:-1])


# ---- the managers' part of H1 -----------------------------------------------------------------------------------------

def test_the_managers_chat_refuses_messages_from_other_sessions_and_keeps_no_auto_memory(ws):
    """The managers' part of H1: the settings and the environment given, whose effect in a real Claude Code is H0's
    measurement (open finding 19)."""
    class Chat:
        session_id, env = "0123456789ab", {"PP_SESSION_ID": "0123456789ab"}
    c = Chat()
    with ws.controller._lock:
        ws.controller.record["session"] = c.session_id
    ws.controller.configure(c)
    assert c.settings_extra == {"env": {"CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1"}}
    assert c.settings_gated == {"crossSessionInbound": ((2, 1, 224), "refuse")}
    assert c.env == {"PP_SESSION_ID": "0123456789ab", "PP_CONTROLLER_CHAT": "1", "CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1"}
    assert "CLAUDE_CODE_DISABLE_AUTO_MEMORY" in chatmod.WRAPPER_NAMES
    c.settings_extra["env"]["CLAUDE_CODE_DISABLE_AUTO_MEMORY"] = "0"
    assert ctl.Controller.MANAGERS_SETTINGS["env"]["CLAUDE_CODE_DISABLE_AUTO_MEMORY"] == "1"     # each chat its own


def test_an_attempts_chat_refuses_messages_from_other_sessions_and_keeps_no_auto_memory(ws, monkeypatch):
    from test_controller_managers_workspace import running
    m, rid = managed(ws)
    attempt, _, _ = running(ws, monkeypatch, rid)
    c = ws.chat(attempt["session"])
    assert c.settings_extra == {"env": {"CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1"}}
    assert c.settings_gated == {"crossSessionInbound": ((2, 1, 224), "refuse")}
    assert c.env.get("CLAUDE_CODE_DISABLE_AUTO_MEMORY") == "1" and "PP_CONTROLLER_CHAT" not in c.env


def test_the_managers_settings_keep_the_workspaces_pins_and_the_key_goes_only_to_a_build_that_takes_it(tmp_path):
    """The cold read's finding 3, kind D: what a manager's chat's claude is given as `--settings`, merged over the local
    provider's file, keeps bare mode off and the loader variables empty beside the memory pin; and crossSessionInbound
    is given only where the start's version is read at its floor or above."""
    from proofpane_workspace import mcp, settings
    base = settings.claude_settings("/usr/bin/python3", "/opt/pp", managed=False)
    path = tmp_path / "settings.json"
    path.write_text(json.dumps(base))
    merged = json.loads(mcp.settings_value(str(path), [], ctl.Controller.MANAGERS_SETTINGS))
    assert merged["env"] == dict(base["env"], CLAUDE_CODE_DISABLE_AUTO_MEMORY="1")
    assert merged["env"]["CLAUDE_CODE_SIMPLE"] == "0" and all(merged["env"][n] == "" for n in settings.LOADER_ENV)
    assert merged["hooks"] == base["hooks"]
    keys = ctl.Controller.MANAGERS_GATED
    assert mcp.gated(keys, (2, 1, 223)) == {} and mcp.gated(keys, None) == {}
    assert mcp.gated(keys, (2, 1, 224)) == {"crossSessionInbound": "refuse"} == mcp.gated(keys, (2, 2, 0))
    given = json.loads(mcp.with_keys(json.dumps(merged), mcp.gated(keys, (2, 1, 274))))
    assert given["crossSessionInbound"] == "refuse" and given["env"] == merged["env"]
    assert mcp.with_keys(str(path), {}) == str(path)


def test_the_managers_chat_start_gives_the_key_by_the_version_it_read(ws, monkeypatch, tmp_path):
    """Kind D, at the start itself (workspace._chat_start, as the skills hook): the Manager's chat is given
    crossSessionInbound where the version its check read takes it, and not where it is older or not known."""
    import time
    monkeypatch.setattr(ws, "_claude", lambda: "/no/such/claude")
    monkeypatch.setattr(ws, "claude_floor_refusal", lambda claude, cwd, env: None)
    ws._chat_wrapper = str(tmp_path / "chat-claude")
    sid = "0123456789ab"
    with ws.controller._lock:
        ws.controller.record["session"] = sid
    for version, want in (((2, 1, 274), {"crossSessionInbound": "refuse"}), ((2, 1, 200), {}), (None, {})):
        c = chatmod.Chat(sid, str(tmp_path / "s"), str(tmp_path), {}, ws._chat_wrapper)
        ws.controller.configure(c)
        if version is not None:
            ws._read_versions[("/no/such/claude", str(tmp_path))] = (version, time.monotonic())
        assert ws._chat_start(c) is None and c.gated == want, version


def test_the_key_a_start_read_is_in_the_settings_the_chat_connects_with(tmp_path):
    """Kind D, at the connect (chat.Chat._connect): what the start's read gave (`gated`) is set over the settings
    after it answered, as the skills hook is, so the claude it starts is given it."""
    pytest.importorskip("claude_agent_sdk")
    import sys
    seen = {}

    class Options:
        def __init__(self, **kw):
            self.__dict__.update(kw)

    class Client:
        def __init__(self, options):
            self.options = options

        async def connect(self):
            seen["at_connect"] = self.options.settings
            raise RuntimeError("stop here")

    fake = type(sys)("claude_agent_sdk")
    fake.ClaudeAgentOptions, fake.ClaudeSDKClient = Options, Client
    saved = sys.modules.get("claude_agent_sdk")
    sys.modules["claude_agent_sdk"] = fake
    try:
        c = chatmod.Chat("0123456789ab", str(tmp_path), str(tmp_path), {}, "/no/claude", settings=None,
                         before_start=lambda: None)
        c.settings_extra = dict(ctl.Controller.MANAGERS_SETTINGS)
        c.gated = {"crossSessionInbound": "refuse"}
        with pytest.raises(chatmod.ChatError):
            asyncio.run(c._connect())
    finally:
        if saved is not None:
            sys.modules["claude_agent_sdk"] = saved
        else:
            del sys.modules["claude_agent_sdk"]
    got = json.loads(seen["at_connect"])
    assert got.get("crossSessionInbound") == "refuse" and got["env"]["CLAUDE_CODE_DISABLE_AUTO_MEMORY"] == "1"


# ---- no text a session wrote in any carrier --------------------------------------------------------------------------

def test_no_text_a_session_wrote_reaches_any_carrier_into_the_managers_context(ws, monkeypatch):
    """Section 2.2's rule, the workspace's carriers (open findings 13 and 19): a commit's own words, written by a real
    commit in the lane's worktree and read through the workspace's own observed (the cold read's finding 12: a mark
    under a key no code reads could not fail), appear in no carrier: the brief, read_tree, the chat's next message, the
    answers of plan_requirement and start_task, a tool's answer or refusal; a name a session chose appears only in its
    own field. A file at a lane's report's path stands for H5's report: nothing in H2a reads that path, so its mark
    guards H5's reader, not this phase."""
    b64, digest = packet()
    m = on(ws, packet_b64=b64, packet_digest=digest)
    _watch_chat(ws, monkeypatch)
    req = plan(ws, m)
    got = start(ws, req)
    with open(os.path.join(ws._dir(got["session"]), "report.txt"), "w") as fh:
        fh.write("MARK-REPORT-1c9e")
    work = ws._work(got["session"])
    with open(os.path.join(work, "MARK-NAME-55aa.md"), "w") as fh:
        fh.write("hello\n")
    for args in (["add", "MARK-NAME-55aa.md"], ["-c", "user.name=lane", "-c", "user.email=lane@example.com", "commit",
                                                 "-q", "-m", "MARK-COMMIT-88d1"]):
        subprocess.run(["git", "-C", work, *args], check=True, capture_output=True)
    send_talk(ws, message(1, "Make the README say hello."))
    carriers = [ctl.BRIEF, json.dumps(ws.controller.read_tree()), ws.controller._next_message(None)[0] or "",
                json.dumps(req), json.dumps(got),
                json.dumps(ws.controller.file_topic({"title": "t", "talk": [1]})),
                refused(ws.controller.file_topic, {"title": "t", "talk": [7]}),
                refused(ws.controller.withdraw_topic, {"topic": uid()})]
    for text in carriers:
        assert "MARK-REPORT-1c9e" not in text and "MARK-COMMIT-88d1" not in text
    tree = ws.controller.read_tree()
    files = [f for r in tree["requirements"] for t in r["tasks"] for f in t.get("files", [])]
    assert files == [{"text": "MARK-NAME-55aa.md", "named_by": "model"}]
    assert json.dumps(tree).count("MARK-NAME-55aa") == 1


# ---- the skill bar's refusals: a session's path only in its own field, no exception's words --------------------------

class Bar:
    """The skill bar as a start and a continue meet it (skill_improve.check_start), refusing with `refusal`."""

    def __init__(self, refusal):
        self.refusal, self.kinds = refusal, []

    async def word(self):
        return None

    def prewalk(self, *args, **kwargs):
        return None

    def check_start(self, repo, commit=None, work=None, kind="start", where=None, note=True, then=None):
        self.kinds.append(kind)
        return self.refusal


def barred(path):
    from proofpane_workspace import skill_improve as si
    return si.Refusal(si.BARRED.format(path=path, id="a" * 12), "barred", path, "a" * 12)


def cannot_tell(words):
    from proofpane_workspace import skill_improve as si
    return si.Refusal(si.CANNOT_TELL.format(why=words), "cannot_tell")


def given_path(text):
    """The data a refusal of the skill bar's gives after its fixed words."""
    assert text.startswith(ctl.BAR_BARRED + " "), text
    return json.loads(text[len(ctl.BAR_BARRED) + 1:])


SKILL = ".claude/skills/MARK-SKILL-91/SKILL.md"


def test_a_start_the_skill_bar_refuses_gives_the_path_only_in_its_own_field(ws):
    m = on(ws)
    req = plan(ws, m)
    ws.skill_improve = Bar(barred(SKILL))
    text = refused(start, ws, req)
    assert given_path(text) == {"path": {"text": SKILL, "named_by": "model"}, "proposal": "a" * 12}
    assert text.count("MARK-SKILL-91") == 1 and "controller" in ws.skill_improve.kinds


def test_a_long_path_the_skill_bar_names_is_cut_and_marked(ws):
    m = on(ws)
    req = plan(ws, m)
    long_path = ".claude/skills/" + "s" * 400 + "/SKILL.md"
    ws.skill_improve = Bar(barred(long_path))
    path = given_path(refused(start, ws, req))["path"]
    assert path["cut"] is True and len(path["text"].encode("utf-8")) <= 300 and long_path.startswith(path["text"])


def test_a_continue_the_skill_bar_refuses_gives_the_path_only_in_its_own_field(ws):
    from test_controller_workspace import _passed, _waiting
    m = on(ws)
    got, t = _waiting(ws, m, NOW + 3600)
    _passed(ws, (got, t))
    ws.skill_improve = Bar(barred(SKILL))
    text = refused(ws.controller.continue_task, {"task": got["task"]})
    assert given_path(text)["path"] == {"text": SKILL, "named_by": "model"} and text.count("MARK-SKILL-91") == 1
    assert ws.skill_improve.kinds == ["continue"]


@pytest.mark.parametrize("way", ["start", "continue"])
def test_an_exceptions_words_never_reach_the_manager_through_the_skill_bar(ws, way):
    from test_controller_workspace import _passed, _waiting
    m = on(ws)
    if way == "start":
        req = plan(ws, m)
        ws.skill_improve = Bar(cannot_tell("MARK-EXC-77 the git said so"))
        text = refused(start, ws, req)
    else:
        got, t = _waiting(ws, m, NOW + 3600)
        _passed(ws, (got, t))
        ws.skill_improve = Bar(cannot_tell("MARK-EXC-77 the git said so"))
        text = refused(ws.controller.continue_task, {"task": got["task"]})
    assert text == ctl.BAR_CANNOT_TELL and "MARK-EXC-77" not in text
    # the courses its words name (the fixed list's A5): "Try again later", once the bar can tell, the same start or
    # continue goes; "ask the owner", a question put
    ws.skill_improve = None
    if way == "start":
        assert start(ws, req)["task"]
    else:
        assert asyncio.run(ws.controller.continue_task({"task": got["task"]}))["sent"] == ctl.FIXED_LINE
    assert ws.controller.ask_owner({"text": "The skill bar could not tell: go on?"})["question"]


def test_an_attempts_start_the_skill_bar_cannot_tell_names_the_courses_an_attempt_has(ws):
    """The fixed list's A5, at an attempt, which has no ask_owner: its words name its end with needs_owner and a note,
    and "Try again later" is taken once the bar can tell."""
    m, rid = managed(ws)
    attempt = taken(ws, rid)
    ws.skill_improve = Bar(cannot_tell("MARK-EXC-78 the git said so"))
    text, is_refusal = call(ws, attempt, "start_task", {"repo": "demo", "task": "Edit README.md."})
    assert is_refusal and text == ctl.BAR_CANNOT_TELL_ATTEMPT and "MARK-EXC-78" not in text
    assert ctl.ATTEMPT_TO_OWNER in text and "ask the owner" not in text
    ws.skill_improve = None
    got, is_refusal = call(ws, attempt, "start_task", {"repo": "demo", "task": "Edit README.md."})
    assert not is_refusal and got["task"]


def test_an_unmarked_refusal_of_the_bars_gives_no_name_either(ws):
    from proofpane_workspace import skill_improve as si
    m = on(ws)
    req = plan(ws, m)
    ws.skill_improve = Bar(si.BARRED.format(path=SKILL, id="a" * 12))
    text = refused(start, ws, req)
    assert given_path(text) == {"path": None, "proposal": None} and "MARK-SKILL-91" not in text
