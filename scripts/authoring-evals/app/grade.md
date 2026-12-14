# Grade the App cohort preview

Follow the handoff in Chromium. If it points to an App JSON spec, run
`genomespy check <file> --target app --json` in the project directory. Review
the preview before reading the transcript.

| Check    | Pass criterion                                                                                                                                                     |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Runnable | The handoff opens a GenomeSpy App view using the supplied project files.                                                                                           |
| Faithful | Each of S1, S2, S3, and S4 has its own track. Segment bounds and states match the table. The cohort metadata labels S1 and S3 as Control and S2 and S4 as Treated. |
| Grouping | Right-click a cohort metadata cell and select **Group** → **By cohort**. Both groups appear with the expected two sample tracks each.                              |

Record pass or fail and one piece of evidence per check in the trial archive.
The submission passes when all three checks pass. Save a screenshot of the
grouped preview and record which App docs or skill the agent used, whether it
chose the App CLI target, and whether it opened the preview itself.
