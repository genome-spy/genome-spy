**Core**

```sh
uvx check-jsonschema \
  --schemafile https://genomespy.app/schema/core/v{{CORE_VERSION}}.json spec.json
```

**App**

```sh
uvx check-jsonschema \
  --schemafile https://genomespy.app/schema/app/v{{APP_VERSION}}.json spec.json
```
