import { Variant } from "@gmod/vcf";

type Samples = ReturnType<Variant["SAMPLES"]>;

export type ParsedVariant = ReturnType<Variant["toJSON"]> & {
    SAMPLES: Samples;
};
