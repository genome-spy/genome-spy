// BAM and Tabix share this lazy import. The pool manages its own idle workers
// and can outlive any individual source or GenomeSpy instance.
export { getSharedWorkerPool, unzip } from "@gmod/bgzf-filehandle";
export { RemoteFile } from "generic-filehandle2";
