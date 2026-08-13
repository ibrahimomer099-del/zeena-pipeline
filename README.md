# zeena-pipeline

The catalogue engine behind Zeena Store (زينة ستور). Each night the
`daily refresh` workflow re-checks every listed product's live price and
stock, drops what sold out, re-ranks by real sales, rebuilds the static
catalogue (pages, tree, search shards) and uploads it to object storage.
The storefront app reads only those static files — no server anywhere.

Secrets live in GitHub Actions secrets; nothing sensitive is in this repo.
