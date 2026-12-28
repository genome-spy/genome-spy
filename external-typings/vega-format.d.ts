declare module "vega-format" {
    type Parser = (pattern: string) => (value: string) => Date | null;
    export function timeFormatDefaultLocale(): {
        timeParse: Parser;
        utcParse: Parser;
    };
}
