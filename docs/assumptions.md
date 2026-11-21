# Assumptions

Choices made during the build where the design was silent. The owner reads this list and
confirms or changes each line. Add to it; never remove a line without the owner.

| # | Assumption | Story | Why this reading | Confirmed |
| --- | --- | --- | --- | --- |
| 1 | Late marks are accepted for 24 hours after the day ended | S-025 | The design says "a short grace period" and gives no number | no |
| 2 | The service leader views servants' notebooks and does not set rules | S-052, S-062 | The owner named the class servant and the priest | no |
| 3 | A makhdoum cannot change his own rule | S-062 | Nothing in the design lets him | no |
| 4 | The `example` template module answers at `/_example/greeting`, outside `/v1` and excluded from the OpenAPI contract | S-002 | A template endpoint inside `/v1` could never be removed under the contract rule | no |
| 5 | The boundary check also fails when a controller imports its own module's `infra/`, and when `domain/` imports `platform` | S-002 | Section 5 says a controller never calls a repository and that domain has no NestJS; `platform` is NestJS code | no |
