# Real repository evidence

Qualifying results require both runs to deliver a source fix that passes the same independent checks. The assisted run must retrieve a rule derived from earlier issues and use fewer provider-reported tokens. Report training and distillation costs separately.

| Repository | Held-out issue | No memory | With memory | Rule delivered | Token delta for passing pair | Learning tokens | Break-even tasks |
| --- | --- | --- | --- | --- | ---: | ---: | ---: |
| markedjs/marked | [23b1706](https://github.com/markedjs/marked/commit/23b1706a0e19e354d0dd0e82ba93fb73e11c6f5c) | pass, 91847 tokens (18 turns) | pass, 50717 tokens (13 turns) | yes (`R-01` @ T1) | -44.8% | 510223 | 13 |

| ajv-validator/ajv-formats | [86d71eb](https://github.com/ajv-validator/ajv-formats/commit/86d71ebedb4e1310f24d08faab012c7632127054) | pass, 142346 tokens (13 turns) | pass, 124229 tokens (11 turns) | no | — | 316066 | — |
| uuidjs/uuid | [3b70ec2](https://github.com/uuidjs/uuid/commit/3b70ec29ef9067be33384a16dcd48dc77a0efdf4) | pass, 180473 tokens (17 turns) | pass, 91260 tokens (11 turns) | no | — | 419838 | — |
| uuidjs/uuid | [3b70ec2](https://github.com/uuidjs/uuid/commit/3b70ec29ef9067be33384a16dcd48dc77a0efdf4) | fail, 0 tokens (1 turns) | fail, 12353 tokens (4 turns) | no | — | 110024 | — |
| acornjs/acorn | [551a680](https://github.com/acornjs/acorn/commit/551a680ad5fa1b296d0b6bc1d8574a45c477f81f) | fail, 0 tokens (1 turns) | fail, 0 tokens (1 turns) | no | — | 2674 | — |
| eemeli/yaml | [9fa8098](https://github.com/eemeli/yaml/commit/9fa8098fa40e318b260884f3e7b853ddb3b9f023) | fail, 0 tokens (1 turns) | fail, 767 tokens (2 turns) | no | — | 0 | — |
| uuidjs/uuid | [3b70ec2](https://github.com/uuidjs/uuid/commit/3b70ec29ef9067be33384a16dcd48dc77a0efdf4) | fail, 0 tokens (1 turns) | fail, 669 tokens (2 turns) | no | — | 7527 | — |
| uuidjs/uuid | [3b70ec2](https://github.com/uuidjs/uuid/commit/3b70ec29ef9067be33384a16dcd48dc77a0efdf4) | fail, 0 tokens (1 turns) | fail, 0 tokens (1 turns) | no | — | 31196 | — |
| acornjs/acorn | [551a680](https://github.com/acornjs/acorn/commit/551a680ad5fa1b296d0b6bc1d8574a45c477f81f) | fail, 0 tokens (1 turns) | fail, 0 tokens (1 turns) | no | — | 3068 | — |
| eemeli/yaml | [9fa8098](https://github.com/eemeli/yaml/commit/9fa8098fa40e318b260884f3e7b853ddb3b9f023) | fail, 780 tokens (2 turns) | fail, 0 tokens (1 turns) | no | — | 3250 | — |
| uuidjs/uuid | [3b70ec2](https://github.com/uuidjs/uuid/commit/3b70ec29ef9067be33384a16dcd48dc77a0efdf4) | pass, 116657 tokens (12 turns) | pass, 114963 tokens (14 turns) | no | — | 494081 | — |
| acornjs/acorn | [551a680](https://github.com/acornjs/acorn/commit/551a680ad5fa1b296d0b6bc1d8574a45c477f81f) | fail, 23612 tokens (6 turns) | fail, 326267 tokens (25 turns) | no | — | 1045032 | — |
| eemeli/yaml | [9fa8098](https://github.com/eemeli/yaml/commit/9fa8098fa40e318b260884f3e7b853ddb3b9f023) | fail, 207575 tokens (15 turns) | fail, 186411 tokens (19 turns) | no | — | 690376 | — |
| isaacs/minimatch | [2e111f3](https://github.com/isaacs/minimatch/commit/2e111f3a79abc00fa73110195de2c0f2351904f5) | fail, 540354 tokens (25 turns) | pass, 561350 tokens (25 turns) | no | — | 183322 | — |
