"""The owner's talk and the topics filed from it, the app's side (ade/controller.py, ade/controller_routes.py; 4.343's
design, phase H2a): talk kept word for word and removed, its route to the workspace beside the mirror, the topics the
Manager files and withdraws as the app takes them again, the checks the owner's page keeps for each repository and
how a topic carries them, his presses on a topic and on words another session reported, and no text a session wrote
in what the app gives the Manager. The workspace's side is test_talk_topics_workspace.py."""

import json

import pytest

from proofpane_open import store
from proofpane_open.ade import controller, manager_link, workspace_client
from test_controller import (  # noqa: F401  (fixtures by name)
    C, NO_ROUTE, T0, Workspace, owner, plan, setup, take, uid, ws, events)

DEMO = [{"name": "tests", "command": "pytest -q"}]
WIDE = chr(0x4E2D)      # a character of a wide script: three bytes in UTF-8, one character


def talk(user, *texts, now=T0 + 1):
    return [controller.add_talk(user, t, now=now) for t in texts]


def topic(talk_ns, *, aid=None, title="A topic", words=None, supersedes=None, overrules=None, at=T0 + 10):
    out = {"id": aid or uid(), "kind": "topic", "at": at, "title": title, "talk": list(talk_ns)}
    if words is not None:
        out["words"] = words
    if supersedes is not None:
        out["supersedes"] = supersedes
    if overrules is not None:
        out["overrules"] = overrules
    return out


def withdrawal(request_id, *, aid=None, at=T0 + 20):
    return {"id": aid or uid(), "kind": "withdrawal", "at": at, "request": request_id}


def topics(user):
    with store.connect() as db:
        rows = db.execute("SELECT t.*, q.n, q.text, q.checks, q.withdrawn_at FROM ade_controller_topics t JOIN "
                          "ade_controller_requests q ON q.id = t.request_id AND q.user_id = t.user_id WHERE t.user_id "
                          "= ? ORDER BY q.n", (user["id"],)).fetchall()
    return [dict(r) for r in rows]


def refused_why(user, kind):
    return [e["payload"]["why"] for e in events(user["id"], kind + ".refused")]


def note(user, text, mirror="owner"):
    """A mirrored note in the channel's events, as a link's mirror posts one (ade/link.py): its sequence number."""
    with store.connect() as db:
        cur = db.execute("INSERT INTO ade_link_events (user_id, link_id, client_id, kind, to_name, text, received_at, "
                         "mirror) VALUES (?,?,?,?,?,?,?,?)",
                         (user["id"], "l" * 12, uid(), "note", "owner", text, T0, mirror))
        return cur.lastrowid


def hold_by_link(user):
    with store.connect() as db:
        db.execute("UPDATE ade_controllers SET holder_link = ?, holder_until = ? WHERE user_id = ?",
                   ("l" * 12, T0 + 86400, user["id"]))


# ---- talk ------------------------------------------------------------------------------------------------------------

def test_talk_is_kept_word_for_word_numbered_and_listed_newest_first(owner):
    h, user = owner
    one, two = talk(user, "Make the README say hello.", "And a second line.")
    assert (one["n"], two["n"]) == (1, 2)
    listed = controller.talk_of(user)["talk"]
    assert [m["n"] for m in listed] == [2, 1] and listed[1]["text"] == "Make the README say hello."
    assert [e["payload"] for e in events(user["id"], "talk")][0] == {"n": 1, "chars": 26}
    assert controller.words_of({"kind": "talk", "payload": json.dumps({"n": 1})}) == \
        "You wrote message 1 to the Manager"


def test_talk_is_refused_shaped_like_a_secret_and_kept_nowhere(owner):
    h, user = owner
    with pytest.raises(Exception) as e:
        controller.add_talk(user, "my key is sk-ant-api03-" + "a" * 90)
    assert e.value.status == 400 and "a" * 40 not in str(e.value)     # the shape named, never the value
    assert controller.talk_of(user)["talk"] == []
    # the course its words name (the fixed list's A9): written without the secret, it is kept
    assert "write it without the secret" in str(e.value)
    controller.add_talk(user, "my key is in the vault")
    assert [m["text"] for m in controller.talk_of(user)["talk"]] == ["my key is in the vault"]


def test_a_press_of_words_shaped_like_a_secret_names_the_courses_a_press_has(owner):
    """The fixed list's A10: a note's words are not written again at the press, so its refusal names other paragraphs
    of the note, or the goal written without the secret in the goal box; each is taken."""
    h, user = owner
    key = "sk-ant-api03-" + "a" * 90
    seq = note(user, f"Use the key {key} for the deploy.\n\nAnd add a test for the deploy.")
    with pytest.raises(Exception) as e:
        controller.press_goal(user, seq)
    said = str(e.value)
    assert e.value.status == 400 and key not in said and "a" * 40 not in said
    assert said.endswith(controller.PRESS_SECRET_COURSE + ".") and "write it without the secret" not in said
    made = controller.press_goal(user, seq, words="And add a test for the deploy.")        # other paragraphs
    assert made
    assert controller.add_request(user, "Use the key from the vault for the deploy.")      # the goal box


def test_the_talk_reads_mark_moves_with_what_a_messages_view_is_made_of_and_stands_otherwise(owner):
    """Cold read 4's finding 2: the page reads older pages again only where talk_of's mark moved, so the mark moves with
    each thing a message's view is made of besides its words (a removal, the workspace's hold, a topic filed, superseded
    or withdrawn) and stands where none moved, a new message among them."""
    h, user = owner
    talk(user, "One.", "Two.")
    marks = [controller.talk_of(user)["mark"]]
    assert controller.talk_of(user)["mark"] == marks[-1]                       # read again, nothing changed
    talk(user, "Three.")
    assert controller.talk_of(user)["mark"] == marks[-1]                       # a new message moves nothing older
    with store.connect() as db:
        db.execute("UPDATE ade_controller_talk SET held_at = ? WHERE user_id = ? AND n = 1", (T0, user["id"]))
    marks.append(controller.talk_of(user)["mark"])                            # the workspace holds one
    take(user, topic([2]))
    marks.append(controller.talk_of(user)["mark"])                            # a topic filed
    old = topics(user)[0]["request_id"]
    take(user, topic([2, 3], supersedes=old, aid=uid()))
    marks.append(controller.talk_of(user)["mark"])                            # superseded: the newest topic moved
    controller.withdraw(user, next(t["request_id"] for t in topics(user) if t["withdrawn_at"] is None))
    marks.append(controller.talk_of(user)["mark"])                            # withdrawn
    controller.remove_talk(user, 1)
    marks.append(controller.talk_of(user)["mark"])                            # removed
    # each change moves it from the mark the page read last (the withdrawal brings back the state before the topic,
    # whose views are the same again)
    assert all(a != b for a, b in zip(marks, marks[1:])), marks


def test_a_message_shows_a_goal_that_holds_its_paragraph_whatever_whitespace_was_around_it(owner):
    """Cold read 4's finding 4: both sides strip a topic's words, so a paragraph indented, or ending in spaces, is found
    without the whitespace around it; and the same shapes with none are found as before."""
    h, user = owner
    talk(user, "Fix these:\n\n  - the README\n  - the CHANGELOG", "Make the CHANGELOG say hello.  ",
         "Fix those:\n\n- the LICENSE\n- the NOTICE")
    take(user, topic([1], words="  - the README\n  - the CHANGELOG"))
    take(user, topic([2], words="Make the CHANGELOG say hello.", aid=uid()))
    take(user, topic([3], words="- the LICENSE\n- the NOTICE", aid=uid()))
    by_n = {m["n"]: m["topics"] for m in controller.talk_of(user)["talk"]}
    assert all(len(by_n[n]) == 1 for n in (1, 2, 3)), by_n


def test_an_attach_where_the_topics_words_leave_no_room_takes_the_goal_box_its_words_name(owner):
    """Cold read 4's finding 5, in the default state: a topic within one check's bytes of a request's takes no attach;
    the course its words name there, the topic withdrawn and its words sent from the goal box with the checks typed
    there, in two goals, is taken."""
    h, user = owner
    talk(user, WIDE * 2701)
    take(user, topic([1]))
    (kept,) = topics(user)
    with pytest.raises(Exception) as e:
        controller.attach_checks(user, kept["request_id"], [{"repo": "d", "name": "t", "command": "x"}])
    assert e.value.status == 409 and str(e.value).endswith(controller.ATTACH_PAST_BYTES + ".")
    assert "withdraw the topic and send its words from the goal box" in controller.ATTACH_PAST_BYTES
    controller.withdraw(user, kept["request_id"])
    check = [{"repo": "d", "name": "t", "command": "x"}]
    assert controller.add_request(user, WIDE * 1350, checks=check)["n"]
    assert controller.add_request(user, WIDE * 1351, checks=check)["n"]


def test_a_message_says_a_goal_was_filed_from_it_only_where_the_goal_holds_its_words(owner):
    """The fixed list's C7: a topic names messages 1 and 2 and its words are message 2's alone; message 1 shows no
    goal, message 2 shows it, and a goal of both shows on both."""
    h, user = owner
    talk(user, "Make the README say hello.", "Its first line is hello.")
    take(user, topic([1, 2], words="Its first line is hello."))
    by_n = {m["n"]: m["topics"] for m in controller.talk_of(user)["talk"]}
    assert by_n[1] == [] and len(by_n[2]) == 1
    take(user, topic([1, 2], aid=uid()))
    by_n = {m["n"]: m["topics"] for m in controller.talk_of(user)["talk"]}
    assert len(by_n[1]) == 1 and len(by_n[2]) == 2


def test_the_send_is_refused_while_a_linked_session_holds_the_managers_role(owner):
    """Refused while a hold is kept, live or ended, nothing kept, in words that name no signed message (talk has no signed
    form); the course they name (the fixed list's A11), the role taken back, then the same message sent and kept."""
    h, user = owner
    controller.add_talk(user, "first")
    for until in (T0 + 86400, T0 - 1):                                  # its hold live, then ended
        hold_by_link(user)
        with store.connect() as db:
            db.execute("UPDATE ade_controllers SET holder_until = ? WHERE user_id = ?", (until, user["id"]))
        with pytest.raises(Exception) as e:
            controller.add_talk(user, "second", now=T0)
        assert e.value.status == 403
        assert str(e.value) == controller.TALK_HELD and "Send it from the page" not in str(e.value)
    assert [m["n"] for m in controller.talk_of(user)["talk"]] == [1]
    assert "until you take the role back or choose an account for it; then send again" in controller.TALK_HELD
    manager_link.drop_holder(user)
    controller.add_talk(user, "second")
    assert [m["n"] for m in controller.talk_of(user)["talk"]] == [2, 1]


def test_the_routes_send_list_and_remove_talk_and_each_change_syncs(client, owner, ws):
    h, user = owner
    got = client.post(f"{C}/talk", headers=h, json={"text": "Hello there."})
    assert got.status_code == 200 and got.json()["n"] == 1
    assert client.get(f"{C}/talk", headers=h).json()["talk"][0]["text"] == "Hello there."
    assert client.post(f"{C}/talk/1/remove", headers=h).json()["text"] is None
    assert client.post(f"{C}/talk/1/remove", headers=h).status_code == 409
    assert client.post(f"{C}/talk/9/remove", headers=h).status_code == 404
    assert ws.synced == [user["id"], user["id"]]


def test_a_removed_message_leaves_the_store_and_its_topic_keeps_its_words(owner):
    """Open finding 7: removal takes the message's words and, by the talk round, what the workspace holds of it; a topic
    made of it keeps its words, as every request's are kept."""
    h, user = owner
    talk(user, "Make the README say hello.")
    assert take(user, topic([1]))["taken"] == 1
    removed = controller.remove_talk(user, 1)
    assert removed["text"] is None and removed["removed_at"] is not None and removed["topics"] == [1]
    with store.connect() as db:
        row = db.execute("SELECT * FROM ade_controller_talk WHERE user_id = ? AND n = 1", (user["id"],)).fetchone()
    assert row["text"] == "" and row["digest"] == controller._digest("Make the README say hello.")
    assert topics(user)[0]["text"] == "Make the README say hello."
    assert controller.words_of({"kind": "talk.removed", "payload": json.dumps({"n": 1})}) == "You removed message 1"


def test_a_spoiled_message_is_held_for_the_owners_press_and_cannot_be_filed(owner):
    h, user = owner
    talk(user, "Make the README say hello.")
    with store.connect() as db:
        db.execute("UPDATE ade_controller_talk SET text = 'Make the README say goodbye.' WHERE user_id = ?",
                   (user["id"],))
    assert controller.talk_of(user)["talk"][0]["spoiled"] is True
    assert take(user, topic([1]))["refused"] == 1
    assert refused_why(user, "topic") == ["it names a message held for the owner's press"]


def test_talk_sent_or_removed_moves_the_managers_stamp_so_another_device_reads_again(owner):
    """The cold read's finding 15: talk is not in the Manager's view, which the summary stamps; a message sent or
    removed on one device moves the stamp, and the page on another reads again (talkRead.ts reads at each new view)."""
    from proofpane_open.ade import summary
    h, user = owner
    setup(user)
    before = summary._manager_stamp(user)
    assert before == summary.stamp(summary._drawn(controller.view(user)))      # no talk: the view's own stamp
    talk(user, "one")
    sent = summary._manager_stamp(user)
    assert sent != before and summary._manager_stamp(user) == sent              # a read moves nothing
    controller.remove_talk(user, 1)
    assert summary._manager_stamp(user) not in (before, sent)


def test_a_message_is_filed_as_its_goals_not_withdrawn_and_a_spoiled_one_is_never_held(owner):
    """The cold read's minor findings: a goal withdrawn (an attach files one in its place) is not among what a message
    was filed as; a spoiled message, never sent, is never marked held by a later message's answer."""
    h, user = owner
    talk(user, "Make the README say hello.")
    take(user, topic([1]))
    first = topics(user)[0]["request_id"]
    again = controller.attach_checks(user, first, [{"repo": "demo", "name": "lint", "command": "ruff ."}])
    assert controller.talk_of(user)["talk"][0]["topics"] == [again["n"]]
    talk(user, "Spoiled words.", "Later words.")
    with store.connect() as db:
        db.execute("UPDATE ade_controller_talk SET text = 'Changed.' WHERE user_id = ? AND n = 2", (user["id"],))
        db.execute("UPDATE ade_controller_talk SET held_at = 1 WHERE user_id = ?", (user["id"],))
    spoiled = next(m for m in controller.talk_of(user)["talk"] if m["n"] == 2)
    assert spoiled["spoiled"] is True and spoiled["held"] is False


# ---- talk's route to the workspace -----------------------------------------------------------------------------------

class TalkWorkspace(Workspace):
    """The stand-in workspace with PUT /controller/talk: each body kept; a message held where its number is above the
    last held and the app's `since` is not, as the real workspace's take_talk holds them (test_talk_topics_both.py runs
    the app's round against that handler itself); the removals taken; `talk_held` what it says it holds, which a test
    lowers to stand for a record set aside."""

    def __init__(self):
        super().__init__()
        self.talks, self.talk_held, self.talk_route, self.talk_fails = [], 0, True, False

    def call(self, endpoint, method, path, body=None, timeout=30):
        if path == "/controller/talk" and method == "PUT":
            self.calls.append((method, path, body))
            if not self.talk_route:
                raise workspace_client.WorkspaceCallError(NO_ROUTE.status, str(NO_ROUTE))
            if self.talk_fails:
                raise workspace_client.WorkspaceCallError(502, "The workspace answered 502.")
            self.talks.append(body)
            for m in body["talk"] if body["since"] <= self.talk_held else []:
                if m["n"] > self.talk_held:
                    self.talk_held = m["n"]
            return {"held": self.talk_held, "removed": list(body["removed"])}
        return super().call(endpoint, method, path, body, timeout)


@pytest.fixture
def tws(monkeypatch, ws):
    fake = TalkWorkspace()
    monkeypatch.setattr(workspace_client, "call", fake.call)
    controller._TALK_SESSION.clear()
    controller._TALK_NO_ROUTE.clear()
    return fake


def test_a_sync_sends_talk_the_workspace_does_not_hold_and_marks_it_held(owner, tws):
    h, user = owner
    setup(user)
    talk(user, "one", "two")
    controller.sync(user, "http://workspace.test")
    assert [[m["n"] for m in b["talk"]] for b in tws.talks] == [[1, 2]]
    assert tws.talks[0]["talk"][0]["digest"] == controller._digest("one")
    assert all(m["held"] for m in controller.talk_of(user)["talk"])
    controller.sync(user, "http://workspace.test")
    assert len(tws.talks) == 1                      # nothing new, the same chat: no call


def test_a_spoiled_message_is_never_marked_held_in_the_store_by_a_later_answer(owner, tws):
    """Cold read 2's finding 12: the store, not only the view; a spoiled message was never sent."""
    h, user = owner
    setup(user)
    talk(user, "one", "two")
    with store.connect() as db:
        db.execute("UPDATE ade_controller_talk SET text = 'Changed.' WHERE user_id = ? AND n = 1", (user["id"],))
    controller.sync(user, "http://workspace.test")
    with store.connect() as db:
        rows = {r["n"]: r["held_at"] for r in db.execute("SELECT n, held_at FROM ade_controller_talk WHERE user_id = ?",
                                                          (user["id"],))}
    assert rows[1] is None and rows[2] is not None


def test_a_talk_rounds_failure_is_kept_and_told_until_a_round_is_answered(owner, tws):
    """Cold read 2's finding 3, kind T: a workspace with no talk route (an image from before talk) and any other
    failure are kept and given with the talk; a round answered clears it; each message says whether it is held."""
    h, user = owner
    setup(user)
    talk(user, "one")
    tws.talk_route = False
    controller.sync(user, "http://workspace.test")
    got = controller.talk_of(user)
    assert got["delivery"]["no_route"] is True and got["delivery"]["error"] == "the workspace runs an image from before talk"
    assert [m["held"] for m in got["talk"]] == [False]
    controller._TALK_NO_ROUTE.clear()                                # its wait past: asked again
    tws.talk_route, tws.talk_fails = True, True
    controller.sync(user, "http://workspace.test")
    got = controller.talk_of(user)
    assert got["delivery"]["no_route"] is False and "502" in got["delivery"]["error"]
    tws.talk_fails = False
    controller._TALK_SESSION.clear()
    controller.sync(user, "http://workspace.test")
    got = controller.talk_of(user)
    assert got["delivery"] is None and [m["held"] for m in got["talk"]] == [True]


def test_a_sync_without_talk_calls_no_talk_route(owner, tws):
    h, user = owner
    setup(user)
    controller.sync(user, "http://workspace.test")
    assert tws.talks == [] and "/controller/talk" not in tws.paths()


def test_a_workspace_that_holds_less_than_the_app_believes_is_sent_the_rest_again(owner, tws):
    h, user = owner
    setup(user)
    talk(user, "one", "two")
    controller.sync(user, "http://workspace.test")
    tws.talk_held = 0                               # its record set aside for a fresh one
    controller._TALK_SESSION.clear()                # a new Manager chat, as after a fresh record
    talk(user, "three")
    controller.sync(user, "http://workspace.test")
    assert tws.talks[1]["since"] == 2 and [m["n"] for m in tws.talks[1]["talk"]] == [3]
    assert [m["n"] for m in controller.talk_of(user)["talk"] if not m["held"]] == [3, 2, 1]
    controller.sync(user, "http://workspace.test")
    assert [m["n"] for m in tws.talks[2]["talk"]] == [1, 2, 3] and tws.talk_held == 3


def test_a_removal_is_sent_once_and_a_spoiled_message_never(owner, tws):
    h, user = owner
    setup(user)
    talk(user, "one", "two")
    controller.sync(user, "http://workspace.test")
    controller.remove_talk(user, 1)
    with store.connect() as db:
        db.execute("UPDATE ade_controller_talk SET text = 'changed' WHERE user_id = ? AND n = 2", (user["id"],))
        db.execute("UPDATE ade_controller_talk SET held_at = NULL WHERE user_id = ? AND n = 2", (user["id"],))
    controller.sync(user, "http://workspace.test")
    assert tws.talks[1]["removed"] == [1] and tws.talks[1]["talk"] == []
    controller.sync(user, "http://workspace.test")
    assert len(tws.talks) == 2


def test_a_workspace_without_the_talk_route_is_left_alone_a_while(owner, tws):
    h, user = owner
    setup(user)
    tws.talk_route = False
    talk(user, "one")
    controller.sync(user, "http://workspace.test")
    controller.sync(user, "http://workspace.test")
    assert [p for p in tws.paths() if p == "/controller/talk"] == ["/controller/talk"]


def test_a_body_of_talk_stays_within_its_bound(owner, tws):
    h, user = owner
    setup(user)
    talk(user, *[WIDE * 4000 for _ in range(8)])
    controller.sync(user, "http://workspace.test")
    sent = tws.talks[0]
    assert len(json.dumps(sent, ensure_ascii=False).encode("utf-8")) <= controller.TALK_BODY_MAX
    assert 1 <= len(sent["talk"]) < 8


# ---- the page's checks -----------------------------------------------------------------------------------------------

def test_the_page_keeps_checks_for_each_repository_and_none_removes_them(owner):
    h, user = owner
    controller.set_repo_checks(user, "demo", DEMO, ["secrets/"])
    controller.set_repo_checks(user, "other", [{"name": "lint", "command": "ruff ."}])
    got = controller.repo_checks_of(user)["repos"]
    assert [(r["repo"], r["checks"], r["protected"]) for r in got] == [
        ("demo", DEMO, ["secrets/"]), ("other", [{"name": "lint", "command": "ruff ."}], [])]
    controller.set_repo_checks(user, "other", [])
    assert [r["repo"] for r in controller.repo_checks_of(user)["repos"]] == ["demo"]


@pytest.mark.parametrize("checks, protected, said", [
    ([{"name": "x", "command": "y", "more": 1}], None, "nothing else"),
    ([], ["a/"], "no check of yours"),
    ([{"name": "x", "command": "y"}], ["/abs"], ""),
])
def test_the_pages_checks_are_held_to_a_requests_form(owner, checks, protected, said):
    h, user = owner
    with pytest.raises(Exception) as e:
        controller.set_repo_checks(user, "demo", checks, protected)
    assert e.value.status == 400 and said in str(e.value)


def test_the_page_keeps_at_most_ten_checks_and_its_bytes_bound_across_repositories(owner):
    h, user = owner
    controller.set_repo_checks(user, "a", [{"name": f"c{i}", "command": "true"} for i in range(6)])
    with pytest.raises(Exception) as e:
        controller.set_repo_checks(user, "b", [{"name": f"d{i}", "command": "true"} for i in range(5)])
    # the page's own words, never a request's (the cold read's finding 10: "at most 10" was in both)
    assert str(e.value) == "Your page keeps at most 10 checks across all repositories."
    with pytest.raises(Exception) as e:
        controller.set_repo_checks(user, "b", [{"name": "long", "command": "x" * 1990},
                                               {"name": "long2", "command": "y" * 1990}])
    assert "past 4096" in str(e.value)


def test_a_page_row_that_cannot_be_read_is_shown_so_and_named_and_saving_it_mends_it(owner):
    """The cold read's finding 10: a spoiled row reads as spoiled on the page, never as none; the refusal it causes
    names its repository; saving that repository's checks again replaces it."""
    h, user = owner
    controller.set_repo_checks(user, "demo", DEMO)
    with store.connect() as db:
        db.execute("UPDATE ade_controller_repo_checks SET commands = '[not json' WHERE user_id = ? AND repo = 'demo'",
                   (user["id"],))
    (row,) = controller.repo_checks_of(user)["repos"]
    assert row["repo"] == "demo" and row["spoiled"] is True and row["checks"] == []
    # another repository's save goes through, the spoiled row unmeasured and still spoiled (the W list's deadlock);
    # what the page's checks are needed for is refused naming it
    controller.set_repo_checks(user, "other", [{"name": "lint", "command": "ruff ."}])
    with pytest.raises(Exception) as e:
        controller.press_goal(user, note(user, "Words I typed elsewhere."))
    assert e.value.status == 409 and "for demo cannot be read" in str(e.value)
    controller.set_repo_checks(user, "demo", DEMO)
    assert [(r["repo"], r["spoiled"]) for r in controller.repo_checks_of(user)["repos"]] == [("demo", False),
                                                                                         ("other", False)]


# ---- topics at the take ----------------------------------------------------------------------------------------------

def test_a_topic_is_filed_from_whole_messages_and_carries_the_pages_checks(owner):
    h, user = owner
    controller.set_repo_checks(user, "demo", DEMO)
    talk(user, "Make the README say hello.", "Its first line is hello.")
    assert take(user, topic([2, 1], title="README"))["taken"] == 1
    (t,) = topics(user)
    assert t["text"] == "Make the README say hello.\n\nIts first line is hello."
    assert json.loads(t["talk"]) == [1, 2] and t["kind"] == "topic" and t["by_press"] == 0 and t["title"] == "README"
    assert json.loads(t["checks"])["commands"] == [{"id": 1, "repo": "demo", "name": "tests", "command": "pytest -q"}]
    assert json.loads(t["page"]) == [1]
    words = controller.words_of({"kind": "topic", "payload": json.dumps(events(user["id"], "topic")[0]["payload"])})
    assert words == f"The Manager filed request {t['n']} from your talk"
    assert events(user["id"], "request") == []      # the owner sent no request: the Manager filed it


def test_a_topics_words_are_whole_paragraphs_of_its_talk_word_for_word(owner):
    h, user = owner
    talk(user, "First paragraph.\n\nSecond paragraph.")
    assert take(user, topic([1], words="Second paragraph."))["taken"] == 1
    assert topics(user)[0]["text"] == "Second paragraph."
    assert take(user, topic([1], words="Second para"))["refused"] == 1
    assert refused_why(user, "topic") == ["its words are not in the talk it names, word for word, as whole paragraphs"]


@pytest.mark.parametrize("names, said", [
    ([9], "it names a message the owner did not write or removed"),
    ([], "its talk is not 1 to 50 different message numbers"),
    ([1, 1], "its talk is not 1 to 50 different message numbers"),
])
def test_a_topic_naming_talk_that_is_not_the_owners_is_refused(owner, names, said):
    h, user = owner
    talk(user, "Make the README say hello.")
    assert take(user, topic(names))["refused"] == 1
    assert refused_why(user, "topic") == [said]


def test_a_topic_with_no_title_is_refused(owner):
    h, user = owner
    talk(user, "hello")
    assert take(user, topic([1], title="  "))["refused"] == 1
    assert refused_why(user, "topic") == ["it has no title"]


def test_a_topic_of_a_removed_message_is_refused(owner):
    h, user = owner
    talk(user, "hello")
    controller.remove_talk(user, 1)
    assert take(user, topic([1]))["refused"] == 1


def test_an_addition_supersedes_an_unplanned_topic_which_is_withdrawn(owner):
    h, user = owner
    talk(user, "Make the README say hello.", "Also say goodbye.")
    take(user, topic([1]))
    old = topics(user)[0]
    assert take(user, topic([1, 2], supersedes=old["request_id"], overrules=[1]))["taken"] == 1
    old, new = topics(user)
    assert old["withdrawn_at"] is not None and new["supersedes"] == old["request_id"]
    assert json.loads(new["overrules"]) == [1]
    assert controller.words_of({"kind": "topic", "payload": json.dumps(events(user["id"], "topic")[1]["payload"])}) == \
        f"The Manager filed request {new['n']} from your talk, in place of request {old['n']}"


def test_a_planned_topic_superseded_stays_open_for_its_manager(owner):
    h, user = owner
    talk(user, "Make the README say hello.", "Also say goodbye.")
    take(user, topic([1]))
    old = topics(user)[0]
    assert take(user, plan(old["request_id"], "Make the README say hello."))["taken"] == 1
    assert take(user, topic([1, 2], supersedes=old["request_id"]))["taken"] == 1
    assert topics(user)[0]["withdrawn_at"] is None


def test_the_manager_withdraws_a_topic_it_filed_and_nothing_else(owner):
    """Open finding 10's second half: a goal from the goal box, a pressed goal and a topic the owner's press touched
    are his alone to withdraw."""
    h, user = owner
    talk(user, "one")
    take(user, topic([1]))
    mine = topics(user)[0]
    goal = controller.add_request(user, "A goal from the box.")
    pressed = controller.press_goal(user, note(user, "Words I typed elsewhere."))
    controller.set_repo_checks(user, "demo", DEMO)
    touched = controller.attach_checks(user, mine["request_id"], [{"repo": "other", "name": "lint",
                                                                    "command": "ruff ."}])
    assert take(user, withdrawal(goal["id"]), withdrawal(pressed["id"]), withdrawal(touched["id"]),
                withdrawal(mine["request_id"]))["refused"] == 4
    assert refused_why(user, "withdrawal") == [
        "it names no topic the Manager filed", "it names no topic the Manager filed",
        "the owner's press touched that topic: his to withdraw", "it is withdrawn already"]
    talk(user, "two")
    take(user, topic([2]))
    fresh = topics(user)[-1]
    assert take(user, withdrawal(fresh["request_id"]))["taken"] == 1
    assert controller.words_of({"kind": "withdrawal", "payload": json.dumps({"n": fresh["n"]})}) == \
        f"The Manager withdrew request {fresh['n']}, a topic it filed"


def test_a_topic_made_while_a_linked_session_held_the_role_is_refused(owner):
    h, user = owner
    talk(user, "one")
    with store.connect() as db:
        controller.journal(db, user["id"], "holder", {"to": "l" * 12}, now=T0, at=T0)
    assert take(user, topic([1], at=T0 + 5))["refused"] == 1


# ---- the join rule, a topic's plan, and the press that attaches checks ----------------------------------------------

def test_the_page_and_the_press_join_into_one_set_in_that_order(owner):
    """Open finding 11's join rule: the page's commands, then the press's, numbered from 1; one protected group a
    repository, the page's paths then the press's, a path named twice kept once."""
    h, user = owner
    controller.set_repo_checks(user, "demo", DEMO, ["secrets/"])
    talk(user, "Make the README say hello.")
    take(user, topic([1]))
    first = topics(user)[0]
    view = controller.attach_checks(user, first["request_id"], [{"repo": "demo", "name": "lint", "command": "ruff ."}],
                                    [{"repo": "demo", "paths": ["secrets/", "keys/"]}])
    new = topics(user)[1]
    assert view["id"] == new["request_id"] and new["by_press"] == 1 and new["supersedes"] == first["request_id"]
    kept = json.loads(new["checks"])
    assert kept["commands"] == [{"id": 1, "repo": "demo", "name": "tests", "command": "pytest -q"},
                                {"id": 2, "repo": "demo", "name": "lint", "command": "ruff ."}]
    assert kept["protected"] == [{"repo": "demo", "paths": ["secrets/", "keys/"]}]
    assert json.loads(new["page"]) == [1] and topics(user)[0]["withdrawn_at"] is not None


def test_a_press_that_would_pass_ten_checks_is_refused(owner):
    h, user = owner
    controller.set_repo_checks(user, "demo", [{"name": f"c{i}", "command": "true"} for i in range(8)])
    talk(user, "hello")
    take(user, topic([1]))
    with pytest.raises(Exception) as e:
        controller.attach_checks(user, topics(user)[0]["request_id"],
                                 [{"repo": "demo", "name": f"p{i}", "command": "true"} for i in range(3)])
    assert e.value.status == 409 and "pass 10" in str(e.value)
    assert "its checks, the page's and those the owner's press attached, pass 10" in str(e.value)


def test_the_bounds_of_checks_name_what_they_count(owner):
    """The fixed list's C41 and C43: eleven checks for one repository are refused in the page's words, not a request's;
    an attach past ten with those attached before names those two, the page's not among them."""
    h, user = owner
    with pytest.raises(Exception) as e:
        controller.set_repo_checks(user, "demo", [{"name": f"c{i}", "command": "true"} for i in range(11)])
    assert e.value.status == 400 and str(e.value) == "Your page keeps at most 10 checks across all repositories."
    talk(user, "hello")
    take(user, topic([1]))
    first = controller.attach_checks(user, topics(user)[0]["request_id"],
                                     [{"repo": "demo", "name": f"a{i}", "command": "true"} for i in range(6)])
    with pytest.raises(Exception) as e:
        controller.attach_checks(user, first["id"], [{"repo": "demo", "name": f"b{i}", "command": "true"}
                                                     for i in range(5)])
    assert e.value.status == 400
    assert str(e.value) == "These checks with those attached before: its checks, those attached before and these, pass 10."


def test_overrules_given_twice_are_refused_at_the_take_in_words_that_say_so(owner):
    """The fixed list's C47: a number given twice is a number, so the refusal says what it holds to."""
    h, user = owner
    talk(user, "Make the README say hello.", "Its first line is hello.")
    take(user, topic([1]))
    old = topics(user)[0]["request_id"]
    got = take(user, topic([1, 2], supersedes=old, overrules=[1, 1], aid=uid()))
    assert got["refused"] == 1
    assert refused_why(user, "topic")[-1] == "what it overrules is not 1 to 50 different message numbers"


def test_a_topic_his_press_touched_is_changed_by_his_press_alone_and_his_checks_survive_it(owner):
    """Open finding 10's first half, under the integrating session's ruling of 07:53 UTC on 2026-11-30 (the cold read's
    finding 2): a supersession withdraws what it replaces, so the Manager's addition to a topic his press touched is
    refused and the topic stands; his next attach carries the checks he attached before, and its mark."""
    h, user = owner
    talk(user, "Make the README say hello.", "Also say goodbye.")
    take(user, topic([1]))
    pressed = controller.attach_checks(user, topics(user)[0]["request_id"],
                                       [{"repo": "demo", "name": "lint", "command": "ruff ."}])
    assert take(user, topic([1, 2], supersedes=pressed["id"]))["refused"] == 1
    assert refused_why(user, "topic")[-1] == ("it supersedes a goal the owner's press made or touched, which his "
                                              "press alone changes")
    again = controller.attach_checks(user, pressed["id"], [{"repo": "demo", "name": "types", "command": "mypy ."}])
    latest = topics(user)[-1]
    assert latest["request_id"] == again["id"] and latest["by_press"] == 1
    assert [c["name"] for c in json.loads(latest["attached"])["commands"]] == ["lint", "types"]
    assert [c["name"] for c in json.loads(latest["checks"])["commands"]] == ["lint", "types"]


def test_checks_are_not_attached_while_a_hold_is_kept_live_or_ended(owner):
    """Cold read 2's finding 5, the app's site: holder_kept refuses with a hold live or ended, as the page withholds
    the press for both (ManagerTalk.test.tsx)."""
    h, user = owner
    talk(user, "Make the README say hello.")
    take(user, topic([1]))
    first = topics(user)[0]["request_id"]
    for until in (T0 + 86400, T0 - 1):
        hold_by_link(user)
        with store.connect() as db:
            db.execute("UPDATE ade_controllers SET holder_until = ? WHERE user_id = ?", (until, user["id"]))
        with pytest.raises(Exception) as e:
            controller.attach_checks(user, first, [{"repo": "demo", "name": "t", "command": "true"}])
        assert e.value.status == 403, until


def test_the_manager_cannot_supersede_a_goal_his_press_made(owner):
    h, user = owner
    pressed = controller.press_goal(user, note(user, "Words I typed elsewhere."))
    talk(user, "Ship the notes.")
    assert take(user, topic([1], supersedes=pressed["id"]))["refused"] == 1
    with store.connect() as db:
        assert db.execute("SELECT withdrawn_at FROM ade_controller_requests WHERE id = ?",
                          (pressed["id"],)).fetchone()[0] is None


def _near_the_instructions_bound(user):
    """A topic of 3,900 characters and three goals from the goal box of 4,000, unplanned: about 16,300 bytes of the
    17,408 the instructions leave for unplanned requests, so a replacement fits only with the one it replaces out."""
    talk(user, "x" * 3900, "And more.")
    take(user, topic([1]))
    for c in "abc":
        controller.add_request(user, c * 4000)
    return topics(user)[0]["request_id"]


def test_an_attach_near_the_instructions_bound_measures_without_the_topic_it_replaces(owner):
    """Cold read 2's finding 1 at attach_checks: add_request_in's own bound reads the replacement as it will stand."""
    h, user = owner
    first = _near_the_instructions_bound(user)
    view = controller.attach_checks(user, first, [{"repo": "demo", "name": "t", "command": "true"}])
    assert view["n"] > 0


def test_a_supersession_near_the_instructions_bound_measures_without_the_topic_it_replaces(owner):
    """Cold read 2's finding 1 at _take_topic, the second site: the same reading, through the Manager's addition."""
    h, user = owner
    first = _near_the_instructions_bound(user)
    assert take(user, topic([1, 2], supersedes=first))["taken"] == 1


def test_checks_his_press_attached_that_cannot_be_read_hold_for_him(owner):
    """The cold read's finding 14: attached checks that cannot be read are never read as none."""
    h, user = owner
    talk(user, "Make the README say hello.")
    take(user, topic([1]))
    pressed = controller.attach_checks(user, topics(user)[0]["request_id"],
                                       [{"repo": "demo", "name": "lint", "command": "ruff ."}])
    with store.connect() as db:
        db.execute("UPDATE ade_controller_topics SET attached = '{not json' WHERE request_id = ?", (pressed["id"],))
    with pytest.raises(Exception) as e:
        controller.attach_checks(user, pressed["id"], [{"repo": "demo", "name": "types", "command": "mypy ."}])
    assert e.value.status == 409 and "cannot be read" in str(e.value)
    with store.connect() as db:
        assert db.execute("SELECT withdrawn_at FROM ade_controller_requests WHERE id = ?",
                          (pressed["id"],)).fetchone()[0] is None


def test_the_bound_measures_a_replacement_without_what_it_replaces_and_with_its_own_number(owner):
    """The cold read's findings 6 and 13: an attach that leaves the topics as large as they were is not refused for
    counting the topic it replaces twice; and the item is measured with the number the request will take."""
    h, user = owner
    n = 0
    while True:
        n += 1
        talk(user, ("x" * 1999) + str(n % 10))
        if take(user, topic([n]))["refused"]:
            break
    last = topics(user)[-1]                        # the newest kept: the refused one was never kept
    view = controller.attach_checks(user, last["request_id"], [{"repo": "demo", "name": "t", "command": "true"}])
    assert view["n"] > 0
    with store.connect() as db:
        unplanned = [controller._request_item(r) for r in controller._unplanned(db, user["id"])]
    waiting = {"by": "owner", "requests": unplanned, "more_requests": 0, "decisions": [], "more_decisions": 0}
    assert len(controller._canon(waiting)) <= controller.TOPICS_WAITING_MAX


def test_a_page_change_reaches_only_topics_filed_after_it(owner):
    h, user = owner
    talk(user, "one", "two")
    take(user, topic([1]))
    controller.set_repo_checks(user, "demo", DEMO)
    take(user, topic([2]))
    first, second = topics(user)
    assert first["checks"] is None and json.loads(second["checks"])["commands"][0]["name"] == "tests"


def test_a_topics_plan_must_take_every_check_the_page_gave_it(owner):
    """Open finding 9 at the app's take: a plan choosing fewer than the page's commands in one of its repositories
    refused; one choosing them all, and any of the press's, taken."""
    h, user = owner
    controller.set_repo_checks(user, "demo", [{"name": "tests", "command": "pytest -q"},
                                              {"name": "types", "command": "mypy ."}])
    talk(user, "Make the README say hello.")
    take(user, topic([1]))
    t = topics(user)[0]
    pressed = controller.attach_checks(user, t["request_id"], [{"repo": "demo", "name": "lint", "command": "ruff ."}])
    few = dict(plan(pressed["id"], "Make the README say hello."), checks=[1])
    assert take(user, few)["refused"] == 1
    assert refused_why(user, "plan") == [
        "it does not take every check the owner's page gave this topic in its repositories"]
    whole = dict(plan(pressed["id"], "Make the README say hello."), checks=[1, 2])
    assert take(user, whole)["taken"] == 1


def test_a_goal_from_the_box_keeps_its_free_choice_of_checks(owner):
    h, user = owner
    request = controller.add_request(user, "Make the README say hello.", checks=[
        {"repo": "demo", "name": "tests", "command": "pytest -q"}, {"repo": "demo", "name": "types", "command": "mypy ."}])
    assert take(user, dict(plan(request["id"], "Make the README say hello."), checks=[2]))["taken"] == 1


# ---- the topics' bound, and a paragraph past a topic's room ----------------------------------------------------------

def test_unplanned_topics_leave_the_goal_box_room_for_one_whole_goal(owner):
    """Open finding 14: the topics not yet planned may fill TOPICS_WAITING_MAX, measured as add_request measures the
    unplanned requests, and the topic that would pass it is refused, while the goal box still takes a goal."""
    h, user = owner
    n = 0
    while True:
        n += 1
        talk(user, ("x" * 1999) + str(n % 10))
        if take(user, topic([n]))["refused"]:
            break
    assert refused_why(user, "topic")[-1].startswith("the topics not yet planned would pass 9215 bytes")
    with store.connect() as db:
        unplanned = [controller._request_item(r) for r in controller._unplanned(db, user["id"])]
    waiting = {"by": "owner", "requests": unplanned, "more_requests": 0, "decisions": [], "more_decisions": 0}
    assert len(controller._canon(waiting)) <= controller.TOPICS_WAITING_MAX
    assert controller.add_request(user, "z" * controller.REQUEST_MAX)["n"] > 0


def test_a_paragraph_too_long_for_a_topic_is_refused_with_the_managers_course(owner):
    h, user = owner
    controller.set_repo_checks(user, "demo", [{"name": "long", "command": "x" * 1990}])
    talk(user, WIDE * 3000)
    assert take(user, topic([1]))["refused"] == 1
    # the fact, in the owner's log where it lands; the course is the Manager's brief's (ask him), never told to him here
    why = refused_why(user, "topic")[0]
    assert why.startswith("it is ") and why.endswith("with its checks") and "ask" not in why


def test_the_owners_own_press_past_the_bound_is_told_what_he_can_do_not_to_ask_himself(owner):
    """The cold read's finding 5: the bound's course is said to whom it is for; the owner's press is his own act."""
    h, user = owner
    controller.set_repo_checks(user, "demo", [{"name": "long", "command": "x" * 1990}])
    with pytest.raises(Exception) as e:
        controller.press_goal(user, note(user, WIDE * 3000))
    assert e.value.status == 409
    assert str(e.value).endswith(controller.PRESS_PAST_BYTES + ".")
    assert "ask the owner" not in str(e.value) and "Manager" not in str(e.value).split(":", 2)[-1]


def test_a_page_row_out_of_its_form_is_spoiled_at_every_reader(owner):
    """Cold read 2's finding 9, the page's rows: one reading (_page_row) at the page's read, another repository's save
    and a topic's take; a list holding an item out of its form is spoiled and named, never readable."""
    h, user = owner
    controller.set_repo_checks(user, "demo", DEMO)
    with store.connect() as db:
        db.execute("UPDATE ade_controller_repo_checks SET commands = ? WHERE user_id = ? AND repo = 'demo'",
                   (json.dumps([{"name": "tests"}]), user["id"]))
    (row,) = controller.repo_checks_of(user)["repos"]
    assert row["spoiled"] is True and row["checks"] == []
    with pytest.raises(Exception) as e:
        controller.press_goal(user, note(user, "Words I typed elsewhere."))
    assert e.value.status == 409 and "for demo cannot be read" in str(e.value)
    talk(user, "Make the README say hello.")
    assert take(user, topic([1]))["refused"] == 1
    assert refused_why(user, "topic")[-1] == ("the checks the owner's page keeps for demo could not be read: the owner "
                                              "saves that repository's checks again on his page")  # cold read 4's 10


def test_attached_checks_of_the_wrong_shape_hold_for_him_never_a_500(owner):
    """Cold read 2's finding 9, the attached set: an object of the wrong shape holds as one that cannot be read."""
    h, user = owner
    talk(user, "Make the README say hello.")
    take(user, topic([1]))
    pressed = controller.attach_checks(user, topics(user)[0]["request_id"],
                                       [{"repo": "demo", "name": "lint", "command": "ruff ."}])
    with store.connect() as db:
        db.execute("UPDATE ade_controller_topics SET attached = ? WHERE request_id = ?",
                   (json.dumps({"commands": [{"name": "lint"}]}), pressed["id"]))
    with pytest.raises(Exception) as e:
        controller.attach_checks(user, pressed["id"], [{"repo": "demo", "name": "types", "command": "mypy ."}])
    assert e.value.status == 409 and "cannot be read" in str(e.value)
    # the course its words name (the fixed list's A18): the topic withdrawn, its words sent from the goal box with its
    # checks typed there, which are that goal's own
    assert str(e.value).endswith("withdraw the topic and send its words from the goal box, with the checks typed there.")
    controller.withdraw(user, pressed["id"])
    sent = controller.add_request(user, "Make the README say hello.", checks=[
        {"repo": "demo", "name": "lint", "command": "ruff ."}, {"repo": "demo", "name": "types", "command": "mypy ."}])
    assert [c["name"] for c in sent["checks"]["commands"]] == ["lint", "types"]


def test_a_topics_page_that_cannot_be_read_is_every_command_at_the_take_and_in_the_mirror(owner):
    """Cold read 2's finding 10: one reading (_topic_page), the strict one, at the app's take and in the mirror, so the
    workspace never offers a free choice the app's take refuses."""
    h, user = owner
    controller.set_repo_checks(user, "demo", [{"name": "tests", "command": "pytest -q"},
                                              {"name": "types", "command": "mypy ."}])
    talk(user, "Make the README say hello.")
    take(user, topic([1]))
    first = topics(user)[0]["request_id"]
    with store.connect() as db:
        db.execute("UPDATE ade_controller_topics SET page = '{not json' WHERE request_id = ?", (first,))
        body = controller.mirror_body(db, user["id"])[0]
        topic_row = controller._topic_row(db, user["id"], first)
        request = db.execute("SELECT * FROM ade_controller_requests WHERE id = ?", (first,)).fetchone()
    (mine,) = [r for r in body["requests"] if r["id"] == first]
    assert mine["topic"]["page"] == [1, 2]
    kept = controller._stored_checks(request)
    assert controller._page_checks_taken(topic_row, kept, [{"id": 1}], {"demo"}) is not None
    assert controller._page_checks_taken(topic_row, kept, [{"id": 1}, {"id": 2}], {"demo"}) is None


def test_a_note_pressed_into_a_goal_is_not_pressed_again_while_that_goal_stands(owner):
    """The press offered again after a remount (cold read 2's minor), the app's site: a second press of one note is
    refused while the goal it made stands; the view says the goal's note, which the page reads (PressGoal.test.tsx)."""
    h, user = owner
    seq = note(user, "Words I typed elsewhere.")
    made = controller.press_goal(user, seq)
    with pytest.raises(Exception) as e:
        controller.press_goal(user, seq)
    assert e.value.status == 409 and f"goal {made['n']}" in str(e.value)
    (seen,) = [r for r in controller.view(user)["requests"] if r["id"] == made["id"]]
    assert seen["topic"] == {"kind": "pressed", "by_press": True, "source": seq}


def test_two_page_rows_that_cannot_be_read_are_each_saved_in_turn(owner):
    """The W list's deadlock: with two spoiled rows, each save was refused for the other; a spoiled row other than the
    one saved stays as it is, unmeasured, so each is mended in turn."""
    h, user = owner
    controller.set_repo_checks(user, "demo", DEMO)
    controller.set_repo_checks(user, "other", [{"name": "lint", "command": "ruff ."}])
    with store.connect() as db:
        db.execute("UPDATE ade_controller_repo_checks SET commands = '[not json' WHERE user_id = ?", (user["id"],))
    controller.set_repo_checks(user, "demo", DEMO)
    assert [(r["repo"], r["spoiled"]) for r in controller.repo_checks_of(user)["repos"]] == [("demo", False),
                                                                                         ("other", True)]
    controller.set_repo_checks(user, "other", [{"name": "lint", "command": "ruff ."}])
    assert [r["spoiled"] for r in controller.repo_checks_of(user)["repos"]] == [False, False]


def test_a_hold_kept_refuses_an_attach_and_a_press_in_words_with_no_signing(owner):
    """The W list: no signed attach or press exists, so their refusal while a hold is kept names no signature."""
    h, user = owner
    talk(user, "Make the README say hello.")
    take(user, topic([1]))
    first = topics(user)[0]["request_id"]
    seq = note(user, "Words I typed elsewhere.")
    hold_by_link(user)
    for act in (lambda: controller.attach_checks(user, first, [{"repo": "demo", "name": "t", "command": "true"}]),
                lambda: controller.press_goal(user, seq)):
        with pytest.raises(Exception) as e:
            act()
        assert e.value.status == 403 and str(e.value) == controller.HELD_BY_LINK
        assert "signature" not in str(e.value)
    # the course the words name (the fixed list's A12): the role taken back (DELETE /holder), then the same attach and
    # press are taken
    assert "until you take the role back" in controller.HELD_BY_LINK
    manager_link.drop_holder(user)
    assert controller.attach_checks(user, first, [{"repo": "demo", "name": "t", "command": "true"}])
    assert controller.press_goal(user, seq)


def test_the_press_names_its_words_as_plural(owner):
    h, user = owner
    with pytest.raises(Exception) as e:
        controller.press_goal(user, note(user, "x" * (controller.REQUEST_MAX + 1)))
    assert str(e.value).startswith("The words are ")


def test_the_owners_courses_past_the_bounds_work(owner):
    """Kind W: the courses the owner is told past the bounds are taken and work: a goal too long as one, sent in
    shorter paragraphs; the topics waiting full, one withdrawn, then the attach goes."""
    h, user = owner
    controller.set_repo_checks(user, "demo", [{"name": "long", "command": "x" * 1990}])
    seq = note(user, (WIDE * 1400) + "\n\n" + (WIDE * 1400))
    with pytest.raises(Exception) as e:
        controller.press_goal(user, seq)
    assert str(e.value).endswith(controller.PRESS_PAST_BYTES + ".")
    made = controller.press_goal(user, seq, words=WIDE * 1400)                   # one paragraph of it: kept
    assert made["n"] > 0
    controller.set_repo_checks(user, "demo", [])
    n = 0
    while True:
        n += 1
        talk(user, ("x" * 1999) + str(n % 10))
        if take(user, topic([n]))["refused"]:
            break
    kept = [t["request_id"] for t in topics(user) if t["kind"] == "topic"]
    big = [{"repo": "demo", "name": f"c{i}", "command": "y" * 300} for i in range(4)]
    with pytest.raises(Exception) as e:
        controller.attach_checks(user, kept[-1], big)
    assert "let the Manager plan one first, or withdraw one" in str(e.value)
    controller.withdraw(user, made["id"])                                        # one withdrawn: room again
    assert controller.attach_checks(user, kept[-1], big)["n"] > 0


def test_the_owners_course_plan_one_first_works_at_both_bounds_it_is_named_at(owner):
    """The fixed list's A16 and A17: "let the Manager plan one first, or withdraw one", at the topics' bound (topics
    the Manager filed, then an attach refused) and at the instructions' (goals from his goal box, then a press
    refused): one planned, the same act is taken; one withdrawn, the next is taken."""
    h, user = owner
    n = 0
    while True:                                                                 # the topics waiting, full
        n += 1
        talk(user, ("x" * 1999) + str(n % 10))
        if take(user, topic([n]))["refused"]:
            break
    kept = [t["request_id"] for t in topics(user) if t["kind"] == "topic"]
    big = [{"repo": "demo", "name": f"c{i}", "command": "y" * 300} for i in range(4)]
    with pytest.raises(Exception) as e:
        controller.attach_checks(user, kept[-1], big)
    assert e.value.status == 409 and "let the Manager plan one first, or withdraw one" in str(e.value)
    assert take(user, plan(kept[0], ("x" * 1999) + "1"))["taken"] == 1         # one planned
    assert controller.attach_checks(user, kept[-1], big)["n"] > 0
    for request_id in kept[1:-1]:
        controller.withdraw(user, request_id)
    # the instructions' bound, BUDGETS["instructions"] less DECISIONS_KEPT, reached by goals from his goal box, filled
    # until a goal of one character is refused there
    goals = []

    def fill():
        for size in (3990, 1000, 200, 40, 1):
            while True:
                try:
                    goals.append(controller.add_request(user, "g" * size + f" {len(goals)}"))
                except Exception as full:
                    assert full.status == 409
                    break
    fill()
    seq = note(user, "Make the README say hello.")
    with pytest.raises(Exception) as e:
        controller.press_goal(user, seq)
    assert e.value.status == 409 and "let the Manager plan one first, or withdraw one" in str(e.value)
    assert "fill what a fresh Manager is given" in str(e.value)
    assert take(user, plan(goals[0]["id"], "g" * 3990 + " 0"))["taken"] == 1    # one planned
    assert controller.press_goal(user, seq)
    fill()
    seq = note(user, "Make the CHANGELOG say hello.")
    with pytest.raises(Exception) as e:
        controller.press_goal(user, seq)
    assert e.value.status == 409 and "fill what a fresh Manager is given" in str(e.value)
    controller.withdraw(user, goals[1]["id"])                                   # one withdrawn
    assert controller.press_goal(user, seq)


def test_a_press_or_an_attach_past_a_requests_bytes_takes_the_course_its_words_name(owner):
    """The fixed list's A14 and A15, in the default state, no checks on his page: a note of one paragraph of 3,000 wide
    characters has no fewer paragraphs to press, and its words go from the goal box in two goals; an attach that would
    take a topic past a request's bytes goes with fewer checks."""
    h, user = owner
    seq = note(user, WIDE * 3000)
    with pytest.raises(Exception) as e:
        controller.press_goal(user, seq)
    assert e.value.status == 409 and str(e.value).endswith(controller.PRESS_PAST_BYTES + ".")
    assert controller.add_request(user, WIDE * 1500)["n"] and controller.add_request(user, WIDE * 1500)["n"]
    talk(user, "Make the README say hello.")
    take(user, topic([1]))
    first = topics(user)[0]["request_id"]
    big = [{"repo": "demo", "name": f"c{i}", "command": "y" * 2000} for i in range(5)]
    with pytest.raises(Exception) as e:
        controller.attach_checks(user, first, big)
    assert e.value.status == 409 and str(e.value).endswith(controller.ATTACH_PAST_BYTES + ".")
    fewer = controller.attach_checks(user, first, big[:2])                      # fewer checks
    assert fewer["n"] > 0
    # and where his page's checks take it past: fewer kept there (the first withdrawn, so the topics waiting have room)
    controller.withdraw(user, fewer["id"])
    talk(user, "w" * 3000)
    take(user, topic([2], aid=uid()))
    second = next(t["request_id"] for t in topics(user) if t["request_id"] not in (first, fewer["id"]))
    controller.set_repo_checks(user, "demo", [{"name": f"p{i}", "command": "z" * 1900} for i in range(2)])
    with pytest.raises(Exception) as e:
        controller.attach_checks(user, second, big[:1])
    assert e.value.status == 409 and str(e.value).endswith(controller.ATTACH_PAST_BYTES + ".")
    controller.set_repo_checks(user, "demo", [])
    assert controller.attach_checks(user, second, big[:1])["n"] > 0


def test_each_request_the_manager_is_given_says_whether_it_is_a_topic_and_whose(owner):
    """Cold read 2's finding 8, kind M: in the packet, a request says "filed" where the Manager filed it, "touched"
    where the owner's press touched it, "pressed" where his press made it, and nothing for a goal from the goal box."""
    h, user = owner
    setup(user)
    talk(user, "Make the README say hello.", "And a licence.")
    take(user, topic([1]))
    take(user, topic([2]))
    second = topics(user)[1]["request_id"]
    controller.attach_checks(user, second, [{"repo": "demo", "name": "t", "command": "true"}])
    controller.press_goal(user, note(user, "Words I typed elsewhere."))
    controller.add_request(user, "A goal from the box.")
    with store.connect() as db:
        p = json.loads(controller.build_packet(db, user["id"], T0 + 1000)[0])
    marks = {r["text"]: r.get("topic") for r in p["instructions"]["requests"]}
    assert marks == {"Make the README say hello.": "filed", "And a licence.": "touched",
                     "Words I typed elsewhere.": "pressed", "A goal from the box.": None}


@pytest.mark.parametrize("rows", [307, 320])
@pytest.mark.parametrize("kind,by_press", [("topic", 0), ("topic", 1), ("pressed", 1)])
def test_the_mirror_holds_every_request_the_packet_gives_with_the_largest_topic_marks(owner, kind, by_press, rows):
    """MIRROR_REQUESTS_BYTES derived again (round 4's fixed list, B1 to B4): the packet's instructions filled with
    one-character topics of each mark (filed, touched, pressed), measured as the fill measures the part, its requests
    with the count it left out: the mirror holds every request the packet gives, within the bound, for each, at 307
    requests, where the filed ones need the most (264 given, 62,811 bytes: cold read 4's finding 3), and at 320."""
    h, user = owner
    setup(user, cap=10)
    at = 1_800_000_000
    with store.connect() as db:
        for n in range(1, rows + 1):
            rid = uid()
            db.execute("INSERT INTO ade_controller_requests (id, user_id, n, text, digest, created_at) VALUES "
                       "(?,?,?,?,?,?)", (rid, user["id"], n, "x", controller._digest("x"), at + n))
            db.execute("INSERT INTO ade_controller_topics (user_id, request_id, kind, title, talk, by_press, page, at) "
                       "VALUES (?,?,?,?,?,?,?,?)", (user["id"], rid, kind, "t", json.dumps(list(range(9999950, 9999999))),
                                                    by_press, "[]", at + n))
        p = json.loads(controller.build_packet(db, user["id"], at + 1000)[0])
        body, _, _ = controller.mirror_body(db, user["id"], at + 1000)
    given = [r["id"] for r in p["instructions"]["requests"]]
    assert [r["id"] for r in body["requests"]][:len(given)] == given
    assert "talk" not in body["requests"][0]["topic"]                    # a topic naming 49 messages costs nothing more
    part = {"requests": body["requests"][:len(given)], "more_requests": rows - len(given)}
    assert controller._json_size(part) <= controller.MIRROR_REQUESTS_BYTES

def test_the_owners_press_makes_a_goal_of_whole_paragraphs_of_his_words_elsewhere(owner):
    h, user = owner
    controller.set_repo_checks(user, "demo", DEMO)
    seq = note(user, "Fix the login page.\n\nAnd its tests.")
    view = controller.press_goal(user, seq, words="And its tests.")
    t = topics(user)[0]
    assert view["text"] == "And its tests." and t["kind"] == "pressed" and t["by_press"] == 1 and t["source"] == seq
    assert json.loads(t["checks"])["commands"][0]["name"] == "tests"
    assert controller.words_of({"kind": "topic.pressed", "payload": json.dumps({"n": view["n"]})}) == \
        f"You made request {view['n']} of words another session reported"
    # a part of a paragraph is refused: asked of another note, since this one's goal stands (a second press is 409)
    with pytest.raises(Exception) as e:
        controller.press_goal(user, note(user, "Fix the login page.\n\nAnd its tests."), words="And its")
    assert e.value.status == 400


def test_only_a_note_of_his_own_words_is_pressed_and_a_sealed_one_takes_the_pages_text(owner):
    h, user = owner
    with pytest.raises(Exception) as e:
        controller.press_goal(user, note(user, "The session's own words.", mirror="session"))
    assert e.value.status == 404
    sealed = note(user, "e2e1." + "A" * 40)
    with pytest.raises(Exception) as e:
        controller.press_goal(user, sealed)
    assert e.value.status == 400
    assert controller.press_goal(user, sealed, text="Words the page opened.")["text"] == "Words the page opened."
    with pytest.raises(Exception) as e:
        controller.press_goal(user, note(user, "Plain words."), text="Other words.")
    assert e.value.status == 409


# ---- the mirror's mark, and no session's text in what the app gives the Manager --------------------------------------

def test_the_mirror_marks_a_topic_and_carries_no_talk(owner):
    h, user = owner
    setup(user)
    controller.set_repo_checks(user, "demo", DEMO)
    talk(user, "Make the README say hello.", "unfiled words of mine")
    take(user, topic([1]))
    goal = controller.add_request(user, "A goal from the box.")
    with store.connect() as db:
        body, _, _ = controller.mirror_body(db, user["id"], T0 + 200)
    marks = {r["id"]: r.get("topic") for r in body["requests"]}
    assert marks[goal["id"]] is None
    (mark,) = [m for m in marks.values() if m]
    assert mark == {"kind": "topic", "by_press": False, "page": [1]}          # its talk the app's alone (round 4, B2)
    assert "unfiled words of mine" not in json.dumps(body)


def test_no_text_a_session_wrote_reaches_the_mirror_or_the_packet(owner):
    """Section 2.2's rule, the app's carriers: a mirrored note of his words, kept by the channel, appears in neither the
    mirror nor the packet the app builds for the Manager; once his press makes a goal of it, the goal's words do, as
    his."""
    h, user = owner
    setup(user)
    seq = note(user, "MARK-NOTE-7f3a")
    with store.connect() as db:
        body, _, _ = controller.mirror_body(db, user["id"], T0 + 200)
        data, _ = controller.build_packet(db, user["id"], T0 + 200)
    assert "MARK-NOTE-7f3a" not in json.dumps(body) and b"MARK-NOTE-7f3a" not in data
    controller.press_goal(user, seq)
    with store.connect() as db:
        body, _, _ = controller.mirror_body(db, user["id"], T0 + 300)
    assert "MARK-NOTE-7f3a" in json.dumps(body)


def test_every_new_journal_line_names_the_manager_and_never_the_controller(owner):
    for kind in ("talk", "talk.removed", "checks.page", "topic.checks", "topic.pressed", "topic", "withdrawal",
                 "topic.refused", "withdrawal.refused"):
        words = controller.words_of({"kind": kind, "payload": json.dumps({"n": 1, "from": 2, "why": "a reason"})})
        assert "controller" not in words.lower() and words != kind, kind


def test_the_pages_view_of_a_request_carries_its_topic_mark(owner):
    """For the page's parts (the record's section 8): a topic's request says so, and whether the owner's press touched
    it; a goal from the box says nothing."""
    h, user = owner
    talk(user, "Make the README say hello.")
    take(user, topic([1]))
    goal = controller.add_request(user, "A goal from the box.")
    listed = {r["id"]: r for r in controller.requests_of(user)["requests"]}
    t = topics(user)[0]
    assert listed[t["request_id"]]["topic"] == {"kind": "topic", "by_press": False, "source": None}
    assert listed[goal["id"]]["topic"] is None
    pressed = controller.attach_checks(user, t["request_id"], [{"repo": "demo", "name": "lint", "command": "ruff ."}])
    listed = {r["id"]: r for r in controller.view(user)["requests"]}
    assert listed[pressed["id"]]["topic"] == {"kind": "topic", "by_press": True, "source": None}
