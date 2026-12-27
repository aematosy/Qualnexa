/** The part of pdfmake that the app uses. */
declare module "pdfmake/build/pdfmake" {
  const pdfMake: {
    addFonts(fonts: Record<string, { normal: string; bold: string }>): void;
    setUrlAccessPolicy(allows: (url: string) => boolean): void;
    createPdf(document: Record<string, unknown>): { download(fileName: string): Promise<void> };
  };
  export default pdfMake;
}
