# Conformance Vectors

This directory is the Bunting conformance bundle: a versioned set of test vectors that pins the wire contract between the admin and every SDK. The admin generates it from its own reference implementations, and each SDK vendors a copy into its test suite and must pass every case. The bundle version is `version` in `manifest.json`.

The contract the vectors pin is specified in the documentation:

- [Config Artifact](https://benjaminbriggs.github.io/Bunting-Documentation/latest/reference/config-artifact/): format, decoding rules, conditions, bucketing and evaluation
- [Config Fingerprint](https://benjaminbriggs.github.io/Bunting-Documentation/latest/reference/config-fingerprint/): the fingerprint encoding
- [Compatibility](https://benjaminbriggs.github.io/Bunting-Documentation/latest/reference/compatibility/): which bundle each release is certified against
- [Changing the Wire Contract](https://benjaminbriggs.github.io/Bunting-Documentation/latest/contributing/changing-the-contract/): the process for changing anything here

## Files

`manifest.json` lists the bundle version and every set, with its file and case count:

```json
{
	"version": "2026-12-19.1",
	"sets": { "bucketing": { "file": "bucketing.json", "count": 124 } },
	"server_sets": {
		"browser_document": { "file": "browser_document.json", "count": 10 }
	}
}
```

`sets` are for every SDK. `server_sets` are only for SDKs that evaluate on a server and send the results to browsers; mobile runners ignore that key.

Every set file is a JSON object with the same `version` and a `cases` array, plus the extra fields listed below.

| File                | Pins                                                                                                                                                                                                                                                        | Case fields                                                                                    |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `bucketing.json`    | The SHA-256 bucket for a salt and identifier                                                                                                                                                                                                                | `salt`, `identifier`, `bucket`, `swift_applicable`                                             |
| `evaluation.json`   | Flag resolution across conditions, ordering, tests, rollouts and value types. Top-level `artifact` is the fixture config, which decodes losslessly.                                                                                                         | `context`, `flag_key`, `environment`, `expected_value`, `expected_source`                      |
| `fingerprint.json`  | Fingerprint encoding (`cases`) and decoding (`decode_cases`) against the same `artifact`                                                                                                                                                                    | `context`, `environment`, `code`; decode cases have `code`, `environment`, `expected_flags`    |
| `signature.json`    | Detached RS256 JWS verification: `valid`, `tampered`, `wrong_kid`, `wrong_key`, `strict_header_rejection`                                                                                                                                                   | `kind`, `config_b64`, `jws`, `verify_kid`, `verify_pem`, `expect_valid`                        |
| `bootstrap.json`    | The shared bootstrap document rules                                                                                                                                                                                                                         | `name`, `valid`, `document`, `reason`, optional `expected_kids`                                |
| `decoding.json`     | Tolerant, typed decoding of hand-built artifacts, including rejected headers                                                                                                                                                                                | `name`, `artifact_b64`, `expected`, and for accepted artifacts `evaluations` and `fingerprint` |
| `empty_fields.json` | An empty string in a context field, or as the reserved `manufacturer` value, counts as missing: a condition on it never matches, whatever the operator. Each flag has a control case with the value present and a case with it empty. Top-level `artifact`. | The same as `evaluation.json`                                                                  |

The server sets:

| File                    | Pins                                                                                                                                                                                                  | Case fields                                                                                                 |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `absent_fields.json`    | A condition on a context field the server has no value for never matches, whatever the operator. Each flag has a control case with the field present and a case with it absent. Top-level `artifact`. | The same as `evaluation.json`                                                                               |
| `browser_document.json` | The browser document a server builds for one context, and what a browser client accepts and reads. Top-level `artifact` (some flags carry `"browser": true`) and `schema`.                            | `name`, `context`, `environment`, `debug`, `expected`; `consumer_cases` have `name`, `document`, `expected` |

`browser-document.schema.json` is the JSON Schema for the documents a producer sends. Every `expected` document in `browser_document.json` is valid under it.

A `context` has `platform`, `os_version`, `app_version`, `build_number`, `device_model`, `language` and `local_id` (a canonical uppercase UUID), and optionally `device_class`, `region` and `reserved_attributes`. A missing optional field means the device has no value for it, and so does an empty string in any field. In the server sets only `local_id` is certain: any other field can be missing.

`expected_source` and the fingerprint `reason` use the same labels: `<environment> default`, `conditional variant (order N)`, `test "<test>" group "<group>"` and `rollout "<rollout>"`.

In `decoding.json`, `expected` is either `{ "accepted": false, "reason": "..." }` or the decoded artifact's summary: `flags` (each with its `type` and, per environment, the `default` and the `order` and `kind` of each surviving variant, where `kind` is `conditional`, `test`, `rollout` or `unrecognized`), `skipped_flags`, and the surviving `tests` and `rollouts` keys.

## Runner obligations

A conformance runner must:

1. **Check the manifest.** Its `version` equals the version the SDK pins, every set file carries the same `version`, each set has exactly the manifest's `count` cases, and the runner covers exactly the sets the manifest lists.
2. **Bucketing.** Run every case whose `swift_applicable` is not `false` (at least 100), treating `identifier` as a UUID, and match `bucket`. Cases flagged `false` use non-UUID identifiers that only a string-hashing implementation such as the admin's can run.
3. **Evaluation.** Decode `artifact` with the SDK's own decoder; it must decode losslessly. For each case, build the context, use `local_id` as the device identifier and a custom-attribute resolver that answers false for every name, evaluate `flag_key` in `environment`, and compare with `expected_value` decoded by the flag's declared type. Runners should also check that the resolved path matches `expected_source`.
4. **Fingerprint.** For each case, compute the fingerprint from the decoded `artifact` and the context; it must equal `code`. Implementations that decode fingerprints must also reproduce every `decode_cases` entry.
5. **Signature.** Verify `jws` over the base64-decoded `config_b64` bytes, trusting only the key `verify_kid` with `verify_pem`. The outcome must equal `expect_valid`.
6. **Bootstrap.** A document is valid exactly when it has a string `app_identifier` and an `endpoint_url` ending in `config.json`. Where `expected_kids` is present, the SDK's bootstrap decoder must keep every public key, in that order.
7. **Empty fields.** Run `empty_fields.json` exactly like evaluation, passing each empty string to the SDK as it is.
8. **Decoding.** Base64-decode `artifact_b64` to the exact `config.json` text and decode it with the SDK's decoder. A case with `accepted: false` must be rejected with exactly `reason`. Otherwise compare the decoded flags, defaults (dates as instants, numbers numerically), variant `order` and `kind`, skipped flags, tests and rollouts with `expected`, then run `evaluations` and `fingerprint` against the decoded artifact.

Runners for SDKs that evaluate on a server for browsers also cover `server_sets`, with the same version and count checks:

9. **Absent fields.** Run `absent_fields.json` exactly like evaluation, building each context from only the fields it has.
10. **Browser document.** Decode `artifact`, build the document for each case's `context` and `environment`, with debugging on exactly when `debug` is true, and compare it with `expected` as a JSON value (numbers numerically). Each produced document must be valid under the schema. A runner for a browser client reads each `consumer_cases` document with the client's own reader: a document with `accepted: false` must be rejected, and otherwise exactly the flags in `readable` must read, with those values.

Never edit vectors to make a test pass. A failing case means the SDK and the reference disagree; fix the implementation, or change the contract through the process linked above.

## How SDKs vendor the bundle

Each SDK keeps a copy of this directory and pins its version in code:

| SDK     | Vendored copy                             | Version pin                                                                 |
| ------- | ----------------------------------------- | --------------------------------------------------------------------------- |
| Swift   | `Tests/BuntingTests/Conformance/`         | `ConformanceRunnerTests.bundleVersion`                                      |
| Android | `bunting/src/test/resources/conformance/` | `BuildInfo.CONFORMANCE_BUNDLE_VERSION` (asserted again in `BuildSmokeTest`) |

The commands that replace each vendored copy, and the rest of the procedure (version pins, tests, pull requests), are in [Changing the Contract](https://benjaminbriggs.github.io/Bunting-Documentation/latest/contributing/changing-the-contract/#5-vendor-the-bundle-into-each-sdk).

## Regenerating

The bundle is generated by [`scripts/generate-vectors.ts`](https://github.com/BenjaminBriggs/Bunting-Admin/blob/main/scripts/generate-vectors.ts), which calls the admin's real decoder, evaluator, bucketing, fingerprint, signing and bootstrap code; nothing is hand-computed. Bump `BUNDLE_VERSION` in that script for any change to the vectors, then run from the `bunting-admin` repository root:

```bash
pnpm run generate-vectors
```

The output is byte-stable: regenerating an unchanged bundle changes no bytes. The admin's CI regenerates the bundle and fails if the committed copy differs.

## Keys

The keys in `keys/` are fixed, test-only material that make the signature vectors in `signature.json` byte-stable. `test-signing-key.pem` (a private key), `test-signing-key.pub.pem` and `wrong-key.pub.pem` are committed on purpose, so that regenerating the bundle never changes its bytes. None of this is real key material; never reuse it outside this suite.
