# Build log

- Checked account, target repository and access before building. GitHub returned 404 for the target and 403 on repository creation. Prepared a separate local checkout and ZIP release path.
- Retrieved the official Melbourne tram archive and inspected calendar, directional stops and trips. Chose a weekday morning and five intersecting routes. Built an eight-stop transfer example for deterministic checks.
- Compared 128 seeded journeys against an independent oracle. A generated zero-second loop exposed illegal reboarding. Fixed and replayed. Restored FIFO priority after a capacity denial. The busiest-first demo changed from 57 to 56 on time. See the routing and simulation notes.
- Checked all 25 legal toy assignments independently. Ran 30 held-out draws plus the demo and audited 155 policy outputs. The forecast plan beats the starter plan by 33 in the demo but loses to busiest-first by four.
- Built an offline street map from a licensed Melbourne extract. Used a separate static build directory for Pages.
- The target later became available as an empty public repository. Confirmed owner, remote, push and admin indicators. The integration separately denied the Pages settings API with HTTP 403. Prepared a static-only branch.
- Initial visual checks exposed overlapping map labels and cramped mobile headings. Repositioned the labels and simplified mobile comparison maps. The browser test initially expected 58 people queuing at 07:15. An independent grouping of the raw closure events gave 56. Corrected the assertion. Local Chromium passed at 1440×900 and 390×844 including route/time edits, passenger traces, state-preserving translation, reset and both links’ targets.
