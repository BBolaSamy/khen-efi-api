# The apps' scenarios against the API (30 November 2026)

Two agents walked the makhdoum app and Church Admin end to end as scenario tests
(`test/int/qa-makhdoum-*.int-spec.ts`, `test/int/qa-church-*.int-spec.ts`), a skeptic argued
each finding was not an issue, and the proven ones were fixed. The tests stay as regression tests.

- Steps exercised: 132; findings: 39; fixed: 28.

## Fixed

| # | Severity | What was wrong | Fix |
| --- | --- | --- | --- |
| A1 | high | Resending a queued mark while the tree is thirsty answers 500 | A replayed mark's stored DayView is revived (tree thirst since/dies_at back to Date) before the DTO maps it, so a replay while the tree is thirsty answers 200 with the first result instead of 500. |
| A2 | high | A guardian's exact entry for his child goes pending when a brother shares the parents' number | match() takes the best: a single high candidate wins over medium ones (a sibling sharing the parents' number), two or more high stay medium (twins unchanged), and 'the name confirms' guard keeps it medium when only a medium candidate carries the typed first name. Unit tests added; assumption 60 replaced by 191. |
| A5 | medium | The tree reminder goes to every living tree not complete today, not only to the tree on its last day | Tree reminder only for trees whose thirst state is last_day at the run (isLastDay in domain, read through ProgressService.summaries). Existing S-042 test data changed to a last_day tree (days closed through yesterday) with its expectations kept, plus a new watered/wilting not-reminded case. Assumption 69 replaced by 192. Same fix covers C18. |
| C18 | low | The 20:00 tree reminder goes to every unfinished living tree, not only to trees on their last day | Fixed together with A5 (same defect). |
| A6 | medium | Item, fasting and Sunday reminders pile up in the inbox of people no account opens | No notification is written for a profile no account opens: NotificationsService.deliver checks IdentityService.openedProfiles, and item and fasting reminders filter each page first. Assumption 193. Same fix covers C17. |
| C17 | low | Reminders are written to the inbox of profiles nobody opens | Fixed together with A6 (same defect). |
| A7 | low | In the week Egypt leaves summer time, the tree reads dead an hour before its last day ends | thirstOf now counts Cairo calendar days (since/dies_at/last_day/thirsty boundaries via cairoDayStart), so death is always a midnight in 23 and 25 hour days. Unit tests for October and April 2027 added. |
| A8 | low | Library reading: an older op_id resent after a newer one is applied again | Every library reading op_id is kept with its first answer in a new table library_reading_op (additive migration, RLS like library_reading, cascades with the reading). A replayed op_id answers its first result and changes nothing. Assumption 195. |
| A10 | low | An inbox cursor that is not an item id answers 500 | The inbox refuses a cursor that is not an item id with 422 validation_failed, field cursor. The OpenAPI query description says so. |
| A11 | low | The written join form accepts a birth date in the future | Every join refuses a birth date that has not passed or is before 1900 (422, field birth_date) through a shared identity domain rule (form-fields.ts) that the edit form now uses too. Assumption 194. |
| A12 | low | The written join form accepts a one-word name | A written profile needs a name of 2 to 6 Arabic words (422, field name), using the same shared rule as the edit form. Assumption 194. |
| A13 | low | «خادمك» lists a servant whose assignment scope does not reach the person | «خادمك» lists only the servants whose class assignment covers the profile with view, within its scope (gender and study year, via grantAllows). Assumption 196. |
| C1 | medium | Reconciliation reports records deleted with deleted:true as extra, so the after-resend alert fires every night | sync_state gets an additive deleted column, set from the accepted PUT (person, cohort, assignment) and cleared by a newer live one. Reconciliation's extra skips deleted refs. Counts are unchanged (C2 waits for the owner). Assumption 197. |
| C3 | medium | A member of a class with no study year gets no stage if the class and membership arrive before the service | syncCohort re-stages every member under a cohort when the cohort arrives or the study year its members see changes, so a class's stage no longer depends on arrival order. Assumption 198. |
| C4 | medium | A class's study year changed by the sync does not move its members to the new stage | Same restageMembers path: a class or service whose study year changes moves its members to that year's stage. |
| C5 | high | A servant can approve a link request to a namesake in another class he does not follow | An approval links only a person the servant follows: the chosen person_ref, or the request's only profile. Otherwise 403 and nothing is linked. The held candidate listing (assumption 60) is unchanged. Assumption 199. |
| C6 | medium | Edit requests ignore the assignment's scope: a boys' servant reads and can decide a girl's request | Edit request list and decide apply mayFollow with the assignment's scope through a new ServantAccess.followed helper. access_log is written only for people in scope. Assumption 200 narrows 176. |
| C7 | medium | Link requests ignore the assignment's scope: list, approve-all and approve | Link request list, approve-all, approve and reject are limited to the people within the servant's scope. Assumption 199 narrows 96. |
| C8 | low | Servant's points board gives person_ref and writes access_log for people outside his scope | The servants' board builds the set of people he follows with the scope, so person_ref, access_log and study_years cover only them. Assumption 201 narrows 189. |
| C9 | low | The servants' board stays visible when the dashboard turns the leaderboard off | The servants' board lists only people with the leaderboard feature (FEATURE_GATE.effective). A year, or every year, where none of the people he follows has it is 403 feature_disabled. Assumption 202. |
| C10 | low | The servants' library list stays visible when the library is turned off for the church | GET /v1/library/books is 403 feature_disabled when the library is off for every place of the services the servant serves (the whole church for the priest). This uses a new FeatureGate.isOnForServices, a pure onForServices rule in features/domain with unit tests, and SupervisionService.servicesServedBy. Adding and removing books stays open to the priest. Assumption 202. |
| C11 | medium | After a rejected provisional link, the class list still shows the deleted marks | forgetSince now returns the deleted days and publishes a new notebook event days.forgotten. Supervision unmarks those daily_summary rows (marked and complete false), so the class list and person summary agree with the notebook. Assumption 203. |
| C12 | low | A mark taken back to 0 still counts as 'marked today' in the class list | daily_summary.marked follows the notebook's definition: value > 0, or for a mark taken back to 0 it asks NOTEBOOK_READER.daysForFollower. The day.marked payload is unchanged, so the existing exact-payload test is untouched. isMarked was added to notebook domain with a unit test. Assumption 204. |
| C13 | low | Retrying an encouragement with the same op_id is refused with 429 once the daily limit is reached | Each encouragement op_id is kept with its first answer in a new table encouragement_op (additive, RLS). It is looked up before the rate limiter, so a retry answers the first result, sends nothing and is not counted. Assumption 205. |
| C14 | medium | A sacrament date recorded on a core: profile is sent to Church Admin | The sacrament relay skips core: person refs. Assumption 206. |
| C15 | low | External projects receive level.up for core: profiles | External events fan-out skips core: person refs. Assumption 206. |
| C16 | low | Church Admin is not told when a person stops being activated because his data was deleted | DataDeletionService publishes a new identity event profile.unlinked (exported via index.ts). PersonActivation listens to it as it does to link.rejected and sends person.unlinked when no account opens the profile any more. Assumption 207. |
| C19 | low | The servant's Sunday digest does not report people past 30 days without communion or confession | The Sunday digest also counts the in-scope members whose latest communion or confession is more than 30 days old. This adds a pastSacramentPeriod domain rule with unit tests, NOTEBOOK_READER.lastConfessions, digestCounts, and params.sacraments_count with a placeholder sentence when it is above 0. No scenario test existed, so a new QA step was added in qa-church-5 ('the Sunday digest also counts ... past 30 days'). It was written after the fix and was never seen failing. Assumption 208 is marked 'ask owner'. |

## Not a bug: the test was wrong

- **A9** A sacrament resent with the same op_id and another date answers with the new date: qa-makhdoum-3 'a sacrament sent again with its op_id ...' now resends the identical body (same date) with the same op_id, because the app's queue resends a write with its original op_id and body and a corrected date is a new op_id (docs/api/README.md Offline, docs/api-conventions.md). The doc is cited in a comment, and both assertions (same answer, one sacrament_event) are kept.

## Missing: a real app needs it, nothing serves it

Built afterwards as S-087 (owner, 30 November 2026): account deletion (A-M2), the upcoming
rule (A3, A-M4), the person's facts and photo (A-M3), sacrament dates waiting for their person
(C20); sign-out (A-M1) and the bell's counter (A-M5) too. The owner answered C2 (counts keep
deleted records) and A-M6 (guardian flows are not a priority). A4 was answered too (as if on time) and built as S-088.

| # | What | Proposal |
| --- | --- | --- |
| A3 | Setting a rule from a later date answers with today's program rule, and nobody can see the upcoming rule | Nothing to fix in the current contract. The test should expect what the docs define: the PUT answer is the rule in force today (source 'program', effective_date null when no earlier personal rule exists). Assert the future version only through the new field below, once it exists. Proposed additive change if the owner wants it: an optional `upcoming` block on RuleView ({effective_date, set_by, weekdays}: the earliest version with effective_date > today) on GET /v1/profiles/{id}/rule, GET /v1/people/{ref}/rule and the PUT answer. It needs openapi.json, routes and docs/api/README.md 'The rule' updated. |
| A-M2 | No way to delete the account itself | Nothing to fix now. When the owner adds it, it could be DELETE /v1/account (op_id plus a typed confirmation). It would delete the data of every profile that only this account opens (the S-075 erasers), remove the links of shared profiles, revoke sessions, delete devices and identities, and delete or anonymise the Account row. It would also send person.unlinked for profiles left with no link. Firebase user deletion and the Apple token revocation stay in the app. |
| C20 | Sacrament dates from Church Admin have no sync guide, are refused before the person arrives, and are not reconciled | Nothing to fix in code now. The doc part can be done at once: add a 'Sacrament dates' section to docs/church-admin-sync.md with the body {sacraments:[{kind,date}]}, the answer {person_ref, added}, 'repeating is harmless', and '404 person_not_synced: send the person first, then retry'. Questions for the owner and Church Admin: should the first migration send the existing confession and communion history? Should a date for a person not synced yet be kept pending (202) like assignments? Should reconciliation get a 'sacrament' kind, or should Church Admin resend the last N days nightly (safe because duplicates are ignored)? |
| A-M4 | The makhdoum's rule screen cannot show a rule that starts later | Nothing to fix now. Later, as an additive change: an `upcoming` block on GET /v1/profiles/{id}/rule (and the follower rule) with effective_date, set_by and weekdays of the next future version, or a `?day=` parameter. Until then the app can show the date from the push's data.effective_date. |
| A-M3 | The owner cannot set the facts the design gives to the app (photo, deacon, married) | Nothing to fix now. A later story would add owner-editable profile facts (photo, deacon, married, marriage date) with op_id, RLS and deletion with the profile's data, and return them from /about. The owner should first say whether Church Admin already holds any of them. |

## For the owner to decide

| # | Question |
| --- | --- |
| A-M6 | A sibling suggestion cannot be dismissed, and a pending join request cannot be withdrawn: Question for the owner: should a guardian be able to (a) hide a sibling suggestion ('not my child') for the whole account, not just one phone, and (b) withdraw his own pending join request, or are the device-local hide and the servant's reject enough? If yes: POST /v1/profiles/suggestions/{id}/dismiss and POST /v1/profiles/join-requests/{id}/withdraw, both with op_id. |
| C2 | GET /v1/integration/counts counts archived people, archived cohorts and removed assignments: Question for the owner and Church Admin: does Church Admin keep deleted people, cohorts and assignments (soft delete) and send their ids in the nightly reconciliation and its own counts? If yes, keep counts as they are and fix the test. If no (hard delete, or live ids only), change both counts and reconcile `extra` together so they skip tombstones: archived people and cohorts, and assignments whose last record had deleted:true. Then document it in church-admin-sync.md under Counts and Nightly reconciliation. |
| A-M1 | No server-side sign-out: the session survives the app's sign-out: Question for the owner: should the app's sign-out also end the Core session on the server (for example POST /v1/auth/sign-out with the refresh token, revoking its session)? Should there be 'sign out of all devices' for a lost or stolen phone (revoke every session of the account)? Today the design only deletes the tokens on the phone, and a rotated refresh token never expires. |
| A-M5 | No unread count or 'mark all read' for the bell: Question for the owner and the app team: does the makhdoum app's bell show an exact unread number, and is 'mark all read' wanted? If yes, add unread_count to the inbox page response (additive) and POST /v1/profiles/{id}/inbox/read-all with op_id. |
| A4 | The 120th complete day marked late loses the next day's complete day from the new part: Question for the owner: when a late mark inside the grace window makes the 120th complete day on a day the nightly close already closed, should the part be promoted as if the mark had come on time (level_since = the day after that day, so the next day's complete day counts for the new part), or does it wait for the next close with that next complete day lost as overflow (assumption 45 as written)? If he picks 'as if on time': at the next close, promoteAt should find the day the part became full (the days_per_part-th complete day since level_since, which can be on or before closedThrough), set level_since to the day after it, and carry the later complete days into the new part. Show complete_days capped at days_needed until the close runs, and update assumption 45. |

## Every step

| Area | Step | Status | Note |
| --- | --- | --- | --- |
| sign-in and session | Emulator ID token exchanged for a Core session (900 s access, refresh, account_id); empty profile picker | works | qa-makhdoum-1 'a teenager signs in...' |
| sign-in and session | Refresh rotates; a reused refresh token revokes the whole session (newest token too); signing in again gives the same account | works | qa-makhdoum-1 'the session...' |
| sign-in and session | Sign-out ends the session on the server | missing | No logout/revoke route; only DELETE /v1/devices/{id}. See A-M1 |
| sign-in and session | Delete my account (App Store requirement for apps with sign-in) | missing | See A-M2 |
| devices | Register the FCM token (same token twice = one device), Church Admin session refused 403, DELETE at sign-out | works | qa-makhdoum-1 'devices...' |
| profiles | Picker after a written join: display_name, stage from the school year, role self, features notebook/library/leaderboard, pin_protected | works | qa-makhdoum-1 |
| profiles | Account screen «بياناتي»: gender, study_year, next_study_year, moves_up_on (next Nayrouz), class, church | works | qa-makhdoum-1, qa-makhdoum-6 (after the Nayrouz move) |
| profiles | Account screen «خادمك»: only the servants whose assignment reaches the person | fixed | A girls'-scope servant is listed for a boy. A13 |
| profiles | Owner edits photo / deacon / married (design section 7 table) | missing | See A-M3 |
| PIN | PIN set on own profile; another session of the same account gets profile_locked on day/progress/about/inbox/medals; wrong PIN tries_before_lock 2; unlock; unlock survives a refresh of the same session | works | qa-makhdoum-1 'a PIN...' |
| joining | Written profile from the class link opens at once (new core: profile, class member, join-requests approved, link notification in the inbox) | works | qa-makhdoum-1 |
| joining | Written profile continues the Church Admin person on a strong match nobody opens | works | qa-makhdoum-1 |
| joining | Role self below sixth primary refused (422 role); the same form as guardian opens; sixth primary may be self | works | qa-makhdoum-1 |
| joining | Written form refuses a birth date in the future | fixed | 2030-01-01 accepted, profile created. A11 |
| joining | Written form refuses a one-word name | fixed | 'أبانوب' accepted as the full name. A12 |
| joining | Guardian types his child's exact data with the father's number; a brother in the same family shares the number | fixed | Outcome pending instead of linked, so no sibling suggestion follows. A2 |
| joining | Guardian with several children: first child from the class link, sibling suggestion by first name, accept links him; profiles kept apart; a stranger gets 403 | works | qa-makhdoum-1 |
| joining | Claim code from Church Admin opens the servant's own notebook in the makhdoum app (stage servant, no leaderboard tab) | works | qa-makhdoum-1 |
| joining | Second account (the child's own phone) on a profile with data waits for the servant, then opens it with all history; a parent leaves; the last link cannot be removed (409) | works | qa-makhdoum-6 |
| joining | Dismiss a sibling suggestion, withdraw a pending join request | missing | See A-M6 |
| notebook | Read today: the 11 program items at 0, 3 core items, editable, progress block at zero, no tree | works | qa-makhdoum-2 |
| notebook | Mark each item type: check, count, cap above target, check above 1 capped, 1.5 / -1 / unknown item refused 422 | works | qa-makhdoum-2 |
| notebook | Complete day = the 3 core items; all 8 others without them is not complete and does not count for the streak | works | qa-makhdoum-2 |
| notebook | Unmark a core item: day not complete, seed removed; mark it again | works | qa-makhdoum-2 |
| notebook | op_id replay on a watered tree returns the first answer and changes nothing (also with another body) | works | qa-makhdoum-2 |
| notebook | op_id replay of a mark made while the tree is thirsty | fixed | 500 internal_error. A1 |
| notebook | Late marks: yesterday editable, completing it after its close waters the tree and restores the streak; 2 days ago 409; tomorrow 422 (read and mark) | works | qa-makhdoum-2 |
| notebook | Grace window by the clock: open at 23:59 of the next day, conflict at 00:00:01 after | works | qa-makhdoum-2 |
| notebook | Week strip and day map over a range (complete/marked per day), 38 days | works | qa-makhdoum-2, qa-makhdoum-3 |
| notebook | GET progress equals the progress block of today's day | works | qa-makhdoum-2 |
| rule | Servant's personal rule from tomorrow: today keeps the program rule; tomorrow follows its weekday (bible 3, core); personal target caps; an item off the rule refused; a weekday with no core item complete when all reach target; rule_changed in the inbox; the makhdoum cannot PUT it | works | qa-makhdoum-2 |
| rule | PUT rule answers with the rule just saved (from a later date); the owner can see it is coming | missing | Answers source program, effective_date null. A3, and A-M4 for the makhdoum's rule screen |
| progress | 30 complete days lived night by night: streak 1..30, streak_milestone exactly on days 5, 15, 25, stage after each close follows the owner's table (1..9), stage never moves at a mark | works | qa-makhdoum-3 |
| progress | Thirst: since = the midnight after the missed day, dies_at = since + 120 h; level 2 thirsty at 12 h, level 4 wilting at 30 h, level 12 last_day at 97 h; dead (level 15) after the 6th missed close; a complete day plants a new seed (stage 1, planted_on); longest streak kept | works | qa-makhdoum-3 |
| progress | A complete day on the tree's last day saves it at any thirst level; it grows at the next close | works | qa-makhdoum-3 |
| progress | The week Egypt leaves summer time: the tree dies at a midnight and its last day lasts until then | fixed | Reads dead at 23:00 on its last day, dies_at 23:00. A7 |
| progress | Levels: part moves at the close of the 120th complete day (not at the mark), complete_days restarts at 0; part 3, then level 2 after 360; level_up notifications 1-2, 1-3, 2-1; level_2 medal dated that day | works | qa-makhdoum-3 |
| progress | The 120th complete day marked late in the grace window moves the part as if on time | fixed (S-088) | The next day's complete day is lost: completeDays 0 instead of 1. A4 |
| medals | Earned medals dated the day that earned them (streak_7, complete_10, tree_seedling at the close, streak_30); locked progress values (complete_50 30/50, streak_100 30/100, tree_big 9/16, fruit_1 9/21, level_2 1/2); never taken back after the tree died | works | qa-makhdoum-3 |
| medals | Medal notifications after the outbox: one per day; two medals of one day are one inbox item with the group text and one push | works | qa-makhdoum-3, qa-makhdoum-4 |
| sacraments | Communion within 90 days (90 ok, 91 and tomorrow 422), confession today only; last dates; the day, streak and tree unchanged | works | qa-makhdoum-3 |
| sacraments | Same op_id resent with another date answers the first result | not a bug (resend the same body) | The answer claims the new date, which was not recorded. A9 |
| sacraments | Sunday reminders: only at the profile's 12:00; communion after 7 days without; confession on the first Sunday only; turned off by preference | works | qa-makhdoum-3 |
| notifications | Preferences: every kind on, default hours (tree 20:00, communion/confession 12:00, fast 07:00); move, turn off; time on a timeless kind, unknown kind, 21:30 refused 422 | works | qa-makhdoum-4 |
| notifications | Inbox newest first, cursor paging, read once (read_at stays), unknown item 404; push carries title = first name, profile_id, kind, inbox_item_id to the guardian's device | works | qa-makhdoum-4 |
| notifications | Inbox cursor that is not an item id | fixed | 500 instead of 422. A10 |
| notifications | Bell badge: unread count / mark all read | missing | See A-M5 |
| notifications | Item reminders: defaults listed; moved/off/unknown item 422; job hour by hour sends only unfinished items due now; same hour twice once; item_reminder kind off stops all | works | qa-makhdoum-4 |
| notifications | Tree reminder on the tree's last day at the profile's hour (21:00 not 20:00); none after completing today | works | qa-makhdoum-4, qa-makhdoum-3 |
| notifications | Tree reminder not sent to a watered tree (only the last day, design section 13) | fixed | Sent to every living tree not complete today. A5 |
| notifications | Fasting reminders on the Coptic calendar of 2027: eve of Jonah, Great Lent, apostles, Virgin, nativity; stations kanuz, Palm Sunday, Good Friday (the day summer time starts), Easter; no weekly fast inside a big fast, in the fifty days, on Christmas Friday 2028, on a Thursday; only at 07:00; off by preference | works | qa-makhdoum-4 |
| notifications | No reminders written for a person no account opens yet | fixed | When he is linked, his inbox already holds old item and fast reminders. A6 |
| library | Shelf for the stage, newest first, fresh; priest's notify_text in the inbox; open, page, page beyond the book 422, finished, op_id replay, book of another stage 404, counts for the servant | works | qa-makhdoum-5; after the Nayrouz move the shelf follows the new stage (qa-makhdoum-6) |
| library | An older reading op_id resent after a newer one changes nothing | fixed | Page goes back from 40 to 10. A8 |
| leaderboard | Year board of school year 10, both classes, only people using the app, servants excluded; exact points 16/10/5 with parts; rules 1/2/10; me rank/points/of; no ids; month board from the 1st with a shared rank 2; bad period 422 | works | qa-makhdoum-5 |
| leaderboard | Board follows a school-year change (approved edit; Nayrouz move) | works | qa-makhdoum-5, qa-makhdoum-6 |
| edit requests | Person asks; only differing fields kept, numbers normalized; a second waiting request 409; servant approves; core: profile changes at once (about shows 9/10); edit_request notification | works | qa-makhdoum-5 |
| delete data | Wrong first name 422; delete removes days, marks, sacraments, links; picker empty; 403 after; off the board; servant sees linked false with no contact | works | qa-makhdoum-5. Not an API answer, so not reported as a finding: profile_contact (the numbers written on the join form, kept as plain text) has no eraser and stays in the database after the deletion |
| stage move | Church Admin rolls the year (study_year 10, class 10): picker stage secondary, progress block unchanged, account screen 10 to 11 | works | qa-makhdoum-6 |
| sync: cohorts | class arrives before its service (class with its own study year), membership applied | works | qa-church-1 week scenario |
| sync: cohorts | class without study year takes its service's: service first | works | member put on prep |
| sync: cohorts | class without study year takes its service's: class and member before the service | fixed | C3: no enrollment at all, never re-evaluated when the service arrives |
| sync: cohorts | class study year changed by a newer record moves its members' stage | fixed | C4 |
| sync: cohorts | archived service stops covering its classes (cohorts list, summary, person 403); restored covers again | works |  |
| sync: people | new person on his study year's stage; newer record applied; stale record applied:false | works |  |
| sync: people | phones replaced not added, any written form; join matches the new number (high), the old one only by name+birth date (pending) | works |  |
| sync: people | deleted:true archives (left out of summaries, person routes 404 person_not_synced); newer record restores | works |  |
| sync: people | study year change moves a person out of a servant's study-year scope at once | works |  |
| sync: users | approved user before his person: 202 waiting_for_person, exchange user_not_provisioned, provisioned when the person arrives | works |  |
| sync: users | user moved to another person: self link moves, servant stage | works |  |
| sync: users | pending -> disabled: refresh refused, exchange 401; approved again signs in | works |  |
| sync: users | admin:true opens the dashboard; admin:false closes it at once | works |  |
| sync: assignments | membership moves class: stage follows (prep), old class list drops him | works |  |
| sync: assignments | servant gender scope on a service; scope changed; stale copy ignored | works |  |
| sync: assignments | servant study-year scope across classes of a service | works |  |
| sync: assignments | removal (deleted:true) removes the permission at once | works |  |
| sync: assignments | assignment waits for person then cohort; deleted while waiting leaves nothing | works |  |
| sync: sacraments | PUT sacraments adds dates once with source church_admin; repeat adds 0 | works |  |
| sync: sacraments | dates for a person not synced yet / lost dates recovered | missing | C20: 404 person_not_synced, not kept, not in reconciliation, not in the sync guide |
| sync: reconciliation | pages: stale and missing; another kind or a finished run_id 409; resent record no longer stale | works |  |
| sync: reconciliation | extra excludes records deleted with deleted:true; no alert after resend | fixed | C1 |
| sync: counts | counts equal Church Admin's (deleted people/cohorts/assignments not counted) | for the owner | C2 |
| follow-up | GET /v1/cohorts for a servant (service + classes), leader (servants cohort), priest (all + servants) | works |  |
| follow-up | cohort summary after a week of history and nightly closes: marked_today, complete_days_7d 4, streak 2, level, watered, last_communion, needs_encouragement false; unlinked member | works | matches the owner's own progress |
| follow-up | person summary: every field incl. longest_streak 4, complete_days_30d, last confession/communion from Church Admin, contact | works |  |
| follow-up | days range (7 days complete/marked), one day read-only, future day 422 | works |  |
| follow-up | medals for a follower equal the owner's, with progress 4 of 10 | works |  |
| follow-up | girls' servant cannot open a boy (403); access_log one row per successful read, none for refused | works |  |
| follow-up | followers: priest and class servant with permissions and last view; servant sees priest and service leader | works |  |
| follow-up | class list after a rejected provisional link | fixed | C11 |
| follow-up | marked_today after a mark taken back to 0 | fixed | C12 |
| rule and level | view-only, out-of-scope and leader PUT rule 403; past date 422; rule from today applies at once; owner's rule screen personal; owner notified | works |  |
| rule and level | level by hand: level_since tomorrow, part from 0, owner notified (level_changed), access_log rule_change/level_change | works |  |
| rule and level | priest sets a servant's rule; leader reads it, cannot set it; user without assignment follows nobody | works |  |
| encouragement | named people with skipped reasons (outside_assignment, not_linked), all_needing with template, signature, text >200 422, 5 a day then 429, other class 403 | works |  |
| encouragement | retry of a sent op_id after the daily limit | fixed | C13 |
| servants follow-up | leader's servants cohort summary (himself excluded), person routes on servants, no makhdoumeen; priest sees leader too; access_log | works |  |
| link requests | pending with two candidates: 422 without person_ref, approve with person_ref, opposite decision 409, approve idempotent, guardian sees profile | works |  |
| link requests | class invite 30 days; join from it provisional/high with phone_matches; approve-all; other class's servant 403 on invite and list | works |  |
| link requests | approving a candidate outside the servant's assignments | fixed | C5 |
| link requests | list / approve-all / approve within the servant's gender scope | fixed | C7 |
| edit requests (servant side) | list, other class 403, core: profile changed at once, Church Admin person sent as person.update_requested with normalized phone, 409 opposite, reject with reason seen by the person, access_log per list | works |  |
| edit requests (servant side) | boys' servant reads/decides a girl's request | fixed | C6 |
| library | priest adds (servant 403) with notify_text push, stage-limited shelf, open/page/finish, page beyond 422, servants see counts without names, remove 204 twice | works |  |
| library | library switched off for the church: servants' list | fixed | C10 (makhdoum's 403 works) |
| points board (servant) | years of the people he follows, points and ranks, year he follows nobody 403, priest all rows with person_ref | works |  |
| points board (servant) | person_ref and access_log only for people within his scope | fixed | C8 |
| points board (servant) | board switched off from the dashboard: servant's board | fixed | C9 (makhdoum's 403 works) |
| messages to Church Admin | person.linked signed (HMAC verifies), X-Core-Event-Id equals body id, evt_ prefix, delivered once | works |  |
| messages to Church Admin | sacrament.recorded for dates recorded in the app, never for Church Admin's dates | works |  |
| messages to Church Admin | core: profile: no person.linked, no person.update_requested | works |  |
| messages to Church Admin | core: profile: sacrament.recorded | fixed | C14 |
| messages to Church Admin | external project level.up for a core: profile | fixed | C15 |
| messages to Church Admin | person.unlinked when the servant rejects the only link | works |  |
| messages to Church Admin | person.unlinked when the guardian deletes the profile's data | fixed | C16 |
| messages to Church Admin | push.send coreLinkRequest to the class's servants only, once an hour; coreEditRequest; servant's own rule change coreRuleChanged; Sunday digest coreFollowUp; no names in texts | works |  |
| messages to Church Admin | refused delivery recorded (attempt 500), retried after backoff with the same id, delivered attempts 2 | works |  |
| jobs: nightly close | dayToClose at Cairo midnight | works |  |
| jobs: nightly close | several midnights in two churches, one skipped and caught up, rerun closes nothing, one day.closed per profile/day, progress and class list after (wilting, needs_encouragement) | works |  |
| jobs: servant digest | each servant counts his scope's people needing encouragement; priest none; zero sends nothing | works |  |
| jobs: servant digest | digest shows people past 30 days without communion/confession | missing | C19 |
| jobs: item reminders | per hour: finished item not reminded, moved time, disabled item, same hour twice once, servant's reminder relayed to Church Admin as push.send | works |  |
| jobs: reminders | no reminders written for a profile nobody opens | fixed | C17 |
| jobs: fasting reminders | eve of the Nativity fast at 07:00 (not 06:00), moved to 08:00, Wednesday inside the fast none, Wednesday outside, turned off, both churches | works |  |
| jobs: tree reminder | 20:00 reminder to a tree on its last day | works |  |
| jobs: tree reminder | no 20:00 reminder for a tree watered yesterday | fixed | C18 |
| dashboard | features table: church, five stages, each service, cells with source | works |  |
| dashboard | service switch notebook off: profile features, day 403 feature_disabled, servant person 403, class list keeps him; on again data back | works |  |
| dashboard | stage switch library off, primary child keeps it, service on beats stage; church switch leaderboard; same op_id once; change log from/to | works |  |
| dashboard | 404 unknown feature/stage/service, a class as service; 403 without admin permission, Church Admin and makhdoum sessions | works |  |
| dashboard | setting min_independent_study_year: default 6, set, 422 invalid, 404 unknown key, 403 servant; join role self follows it | works |  |
| dashboard | integrity report counts this church only, latest marked day of this church (yesterday) not the other church's (today) | works |  |
