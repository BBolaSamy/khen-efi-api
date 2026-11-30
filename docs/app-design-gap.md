# The app design against the API

The clickable prototype "النوتة" (27 November 2026) checked screen by screen against `/v1`
(`docs/routes.md`, `openapi.json`). For each thing a screen shows or does: served, partly
served, missing, in conflict with a decision already taken, or not the backend's job.

The prototype has no network calls; every value in it is mock data or computed in the page.

## 1. Decisions the design and the backend disagree on

These need the owner before any code: the backend follows the design document and the owner's
answers, and the prototype goes another way.

| # | Topic | The prototype | The backend now | Question |
| --- | --- | --- | --- | --- |
| D1 | How a person enters | A **new profile written by the person** from a class link («انضم لفصلك»: name, gender, birth date, school year, own phone, father's and mother's phones); the servant accepts or rejects it. «مفيش بيانات قديمة بنقارن بيها» | Sign-in with Firebase, then **matching against Church Admin's people** (name, birth date, phone; tiers, twins, link requests). People come from Church Admin's sync | Is Church Admin still the source of people, or does the app create profiles that the servant approves? |
| D2 | Sign-in | No sign-in screen at all | Google and Apple through Firebase, then a Core session | Sign-in is fundamental (owner): the design needs these screens |
| D3 | Guardian, several children, PIN | None. Only مخدوم and خادم | A guardian account with several profiles, profile picker, PIN, claim codes | Keep them (the app hides them for now) or drop them? |
| D4 | A complete day | **4 drops**: باكر، الكتاب، السادسة، النوم | **3 core items**: باكر، النوم، الكتاب (owner, 26 Nov, assumption 25) | Is السادسة core? |
| D5 | Fruit and branches | 6 fruits, 3 branches, «الثمرة الجاية» after **7 complete days in a row**, a branch for **15 complete days in one month**, fallen fruit; tree medals for fruits 1/5/10/25 and branches 1/6/12 | Dropped on 27 Nov (owner): stages only, `fruits` and `branches` always 0 | Bring them back with the prototype's rules? |
| D6 | Medals | **140 medals** in 10 categories (streak, levels, agpeya, bible, jesus, metanoia, sacraments, tree, fasts, writing), each with a metric and a goal, and «لحد دلوقتي ٤٧ من ٦٠» | **14 medals** (assumption 50, owner 26 Nov) | Adopt the 140-medal catalogue? It needs metrics the backend does not track (below) |
| D7 | Levels and parts | Level names «بداية، ثبات، نمو، رسوخ، عمق، سهر، يقظة، الأجبية كاملة»; parts «سهل، متوسط، كاملة» | Placeholder names «المستوى الأول…»; parts are numbers | Take the prototype's names as program data? |
| D8 | Points and ranking | Points per school year and per month (attendance 5, each mark 1, complete day 2, finished book 10), a ranking with names and scores of classmates, reset at Nayrouz | Nothing. Design section 9: a follower sees progress; peers see nothing of each other | Allowed for children to see classmates' names and scores? |
| D9 | What a servant sees | Birth date and the mother's phone, with a call button | Progress only (design section 9, privacy) | Show contact details to the servant? |
| D10 | Thirst scale | Levels 0 to 14 (0 watered, 14 dead) | 1 to 15 (the owner's PDF) | Display only: the app can subtract one |

### The owner's answers (27 November 2026)

| # | Decision |
| --- | --- |
| D1 | The person writes their own profile when they join (the prototype's form); the class servant accepts it. Sign-in stays required before it |
| D2 | Sign-in stays (Google, Apple); its screens are the app's, outside this prototype |
| D3 | Guardians are optional: a person with their own phone joins alone, reported to their servant. Guardian accounts stay possible, never required |
| D4–D7 | The owner's documents of 26 and 27 November win over the prototype: 3 core items, no fruit or branches, the 14 medals, the levels as program data. Everything the app shows comes from the server and may be absent: the app must cope with a missing field, medal or name |
| D8 | No ranking and no points between children: a child sees nothing of classmates. **Changed on 30 November 2026:** a board per school year, with names and points (S-086) |
| D9 | The servant may see the person's birth date and phones as optional fields, when they exist |
| D10 | Thirst levels 1 to 15, as the owner's tree document says |

So M3 (points and ranking) and M4 (attendance) are dropped, P7 stays data, and M5 waits.
On 30 November 2026 the owner brought M3 back as story S-086 (one board per school year of the
church); attendance (M4) stays out until Church Admin sends it (owner). Every item of the
day's rule counts as a mark, not only the design's four.

**Done:** D1 and D9 as story S-080 (a profile written from the class link opens at once,
since the servant gave the link; it continues a safe Church Admin match or is a new profile;
the servant's summary carries the optional contact details). P1 to P6 as story S-081. M2 (the
library) as story S-082: the priest adds Drive links from Church Admin for the whole church or
chosen stages; no file is kept. M1 (edit requests) as story S-083: a profile written in the
app changes in the Core at once; a Church Admin person's change is sent to Church Admin. M7 (fasting reminders) as story
S-084, with the Coptic calendar calculated on the server.

## 2. Served by the API today

| Screen | What | Endpoint |
| --- | --- | --- |
| Home, Notebook | Today's items, their targets and values, complete or not; marking an item (drops, checkboxes, Bible chapters, Jesus Prayer count, metanoias), offline with `op_id` («لسه بيتبعت») | `GET /v1/profiles/{id}/days/{day}`, `POST …/marks` |
| Home, Notebook | The rule of the weekday | `GET …/rule` (and the day itself) |
| Home, رحلتي, Tree | Streak, longest streak, level, part, complete days in the part out of 120, the tree: stage 1–30, shape and step («شجرة صغيرة ٢ من ٣»), days it lasts, thirst level, state and hours, when it dies | `GET …/progress` (same block in the day) |
| Levels | Level count, parts per level, days per part, level names; where the profile stands | `GET /v1/programs/{id}` + progress |
| Medals | Earned (key, category, grade = tier, date) and locked with their condition; the latest medal | `GET …/medals` |
| Account | Display name, stage, features | `GET /v1/profiles` |
| Join | Join with name, birth date, phone and a class invite token; result: linked, pending, choice of twins | `POST /v1/profiles/join` |
| Notifications | Push of encouragement, medal, level, link; an inbox (the design has only a bell) | `POST /v1/devices`, `GET …/inbox`, prefs |
| Servant: class | Members with marked today, 7-day complete days, streak, level, needs encouragement | `GET /v1/cohorts/{id}/summary` |
| Servant: child | Streak, level, tree (with thirst), complete days 7 and 30, medal count, last confession and communion, a day read-only | `GET /v1/people/{ref}/summary`, `…/days/{day}` |
| Servant: encourage | Text of the servant's own or the template, to one child or all needing it | `POST /v1/cohorts/{id}/encourage` |
| Servant: requests | Join requests of the class, approve, reject (with notice to the person) | `…/link-requests`, approve, reject |
| Servant: own notebook | «نوتتي» | the same notebook routes on the servant's own profile |
| Sacraments | Recording confession and communion dates | `POST …/sacraments` |

## 3. Partly served: small additions

| # | Screen | Missing piece | Proposed |
| --- | --- | --- | --- |
| P1 | Notebook week strip, «خريطة أيامي», servant's «آخر ٧ أيام» | A day's status for a range of days (complete, missed, today, future); today only one day per call | `GET /v1/profiles/{id}/days?from=&to=` and `GET /v1/people/{ref}/days?from=&to=` returning `{day, complete, marked}` per day |
| P2 | Account, greetings, every gendered text («كمّلت/كمّلتي») | The profile's gender, school year (of 17, graduate included), class name, servant's name, church | Add `gender`, `study_year`, `class`, `servant`, `church` to the profile (from Church Admin's data the Core already holds) |
| P3 | Account, Join | «هتطلع … في عيد النيروز» and the skin change | The next school year and its date in the profile (Church Admin rolls the year on 11 September) |
| P4 | Medals detail «لحد دلوقتي ٤٧ من ٦٠» | The profile's current value for each condition | Add `progress: {value, goal}` to each locked medal |
| P5 | Servant: a child's medals («أوسمة يوسف») | Only the count today | `GET /v1/people/{ref}/medals` (read, logged in `access_log`) |
| P6 | Class list status «آخر يوم لشجرته», «شجرته عطشانة», «ماتناولتش من ٥ أسابيع» | The member summary has no tree thirst and no last communion | Add `tree.thirst_state` and `last_communion` to each member |
| P7 | Levels | Part names (سهل، متوسط، كاملة) | `parts_names` in the program's levels |
| P8 | Notebook item lines («فلنشكر، والمزمور ٥٠»), Agpeya rule bar («قانونك النهارده: المقدمة والمزامير من ١ لـ ٦…») | What each item asks for today, by level | A short description per item and level in the program data |
| P9 | Medal celebration sheet | Nothing tells the app a new medal arrived while it was open | The mark response could carry `new_medals` (medals are judged after the commit, so it would come on the next read) |

## 4. Missing: new features in the design

| # | Feature | Screens | What the backend would need |
| --- | --- | --- | --- |
| M1 | Edit requests | Account «اطلب تعديل بياناتك», servant «تعديل بيانات» (current vs requested, approve or reject, notice) | A request table, servant list/approve/reject, push to both sides. Today the profile's facts come from Church Admin |
| M2 | Library | Library, servant's library | Books per class (Google Drive link, title, author, category, pages, servant's note, «جديد»), servant adds with a push, per person: reading, current page, finished; counts of who opened. Checking a Drive link and its sharing |
| M3 | Points and ranking (if D8 is yes) | Leaderboard, «نقطك جاية منين» | Points from marks, complete days, finished books and attendance; ranking per school year, year or month; reset at Nayrouz |
| M4 | Attendance | Points rule «كل اجتماع بتحضره، خادمك بيسجّله» | A meeting and attendance record by the servant (no screen in the design yet) |
| M5 | Medal metrics (if D6 is yes) | 140 medals | Agpeya hours prayed in full (each hour, all hours in a day), Bible chapters **by book**, totals of Jesus Prayer and metanoias, months of regular confession, fasting kept (Wednesday and Friday, each season), writings, finished books, «تدريب النهارده» |
| M6 | Writings | Medals «writing», privacy note «كتابته، خزنته، مراجعة نفسه» | Personal entries (تأمل، اتعلمت، أحلى آية، صلاة), visible to the owner only (design section 9). No screen in the design yet |
| M7 | Fasting reminders | Fasts «تذكيرات الصوم» | Push on Wednesday and Friday mornings, the day before each big fast, and Lent's stations; a preference to turn them off |
| M8 | Bible highlights and reading progress | Bible reader (تظليل, «قريت ٣٠٪») | Highlights per verse and progress per chapter, if they should follow the person to another phone |
| M9 | New notifications | Book added, join and edit decisions, edit requests to the servant, fasting | New kinds and texts |

## 5. Not the backend's job (in the app)

| What | Where it comes from |
| --- | --- |
| Agpeya texts (the seven hours), Bible text, the Synaxarium, Bible reading of the day | Bundled content in the app (offline); the prototype embeds them |
| Coptic date, fasts of the year, today's fast, the current Agpeya hour | Calculated in the app from the calendar (the prototype does it for 1900–2099) |
| Verse of the day | A list in the app |
| Reader look and font size, dark mode | Saved on the phone |
| Tree drawing, sky by the hour | The app, from the tree block |

## Order suggested

1. The owner answers D1 to D9 (D1 and D2 first: they decide the sign-in and join screens).
2. The small additions P1 to P9 (days range, profile facts, medal progress, member thirst):
   they serve screens already built in the design.
3. Then the new features in the order the app needs them: library (M2), edit requests (M1),
   fasting reminders (M7), then medals and points if they are taken (M5, M3, M4).
