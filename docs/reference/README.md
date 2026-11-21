# Reference material

E3traf's rule engine belongs here:

```
docs/reference/e3traf/tree.ts
docs/reference/e3traf/law.ts
docs/reference/e3traf/badges.ts
docs/reference/e3traf/followup.ts
```

These files are read-only reference. The engine in `src/modules/*/domain` is a port of them,
separated from Firestore, with tests on the same cases. Where the design says behaviour
changes (section 8, "Fixes compared with E3traf's current behaviour"), the design wins.

While the files are missing, the engine is built from the numbers in section 8 of the design
and every assumed rule is listed in `docs/assumptions.md`. When the files arrive: compare,
correct the engine and its data, and run story S-026.
