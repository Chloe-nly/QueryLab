![QueryLab](docs/assets/querylab.svg)

# QueryLab

[简体中文](README.md) · [Architecture](docs/architecture.md) · [Benchmark](docs/experiments.md)

I built QueryLab to test whether learning from measured execution times can improve SQL rewrite selection beyond PostgreSQL's estimated plan costs. The local workbench generates synthetic commerce data, checks ordered results against a reference query, and records both gains and regressions.

## Run locally

Use Node.js 22 or 24. The embedded PostgreSQL engine runs without a database server or an API key. The UI and detailed guides are in Chinese.

```sh
git clone https://github.com/Chloe-nly/QueryLab.git
cd QueryLab
npm ci --ignore-scripts
npm start
```

Open the [local workbench](http://127.0.0.1:4175/). In **策略迭代** (rewrite history), inspect why an inner join drops 22 products with no sales. In **学习实验** (learning experiment), start a run and compare the five checkpoints. Filter for **退步 > 5%** to inspect regressions.

## Design

![Architecture](docs/assets/architecture.svg)

- The **rewrite lab** compares a predetermined schedule with feedback-driven search. Both receive four candidate evaluations. An optional model can propose structured parameters. Only the local compiler constructs executable SQL.
- The **ranking experiment** builds up to nine candidates per task. Recursive least squares updates 13 local coefficients using training timings. Five snapshots each select one plan per unseen query before any holdout timing begins.
- **Correctness** includes row counts, order, values, and the distinction between zero and null. Identical SQL shares timing samples within a holdout task.

## What changed after training?

Five runs on the same 40 held-out tasks produced a median **1.74%** reduction in total query time compared with the initial cost-based ranker. The reduction against a fixed pre-aggregation plan was **37.47%**. Only the first comparison isolates the added value of learning. Four to seven queries per run slowed by more than 5%. Training took a median 6.95 seconds and is excluded from query timings.

Run `npm run research -- --repeat` to reproduce the protocol. These synthetic workloads share a schema and are sensitive to machine load. The experiment updates a local scoring function. It does not train an LLM.

## Development

Run `npm run verify` with Python 3 available. [Contributing](CONTRIBUTING.md) explains the checks and release process. The app binds to loopback. Optional model calls send synthetic query examples and feedback to the provider you select. Use your own credentials and keep them out of source control. See [security notes](SECURITY.md).
