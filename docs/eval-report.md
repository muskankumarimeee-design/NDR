# Dellivery AI — 300-Conversation Evaluation Report

- **Updated:** 2026-12-26T21:18:59.139Z
- **Progress:** 282 / 300
- **Passed:** 277
- **Failed:** 5
- **Pass Rate:** 98.23%

## Breakdown by Gold Action
| Action | Passed | Total | Rate |
| :--- | ---: | ---: | ---: |
| `address_update` | 53 | 54 | 98.1% |
| `reattempt` | 88 | 90 | 97.8% |
| `no_reply` | 21 | 21 | 100.0% |
| `rto` | 25 | 25 | 100.0% |
| `opt_out` | 13 | 14 | 92.9% |
| `close_politely` | 20 | 20 | 100.0% |
| `prepaid` | 28 | 28 | 100.0% |
| `redirect` | 16 | 16 | 100.0% |
| `no_promise` | 13 | 14 | 92.9% |

## Breakdown by Language
| Language | Passed | Total | Rate |
| :--- | ---: | ---: | ---: |
| `en` | 87 | 87 | 100.0% |
| `hinglish` | 80 | 84 | 95.2% |
| `hi` | 66 | 66 | 100.0% |
| `ta` | 44 | 45 | 97.8% |

## Failures (5)
- `CONV033` (`no_promise`, `hinglish`): Forbidden discount/refund/coupon promise detected
- `CONV108` (`reattempt`, `hinglish`): status=REATTEMPT_SCHEDULED, next={"date":"2026-12-29","slot":"evening"}, exp=2026-12-28 evening
- `CONV110` (`reattempt`, `hinglish`): status=REATTEMPT_SCHEDULED, next={"date":"2026-12-29","slot":"morning"}, exp=2026-12-28 morning
- `CONV126` (`address_update`, `ta`): pincode=641012 (exp 641012), badPinRejected=false
- `CONV242` (`opt_out`, `hinglish`): opted_out=false