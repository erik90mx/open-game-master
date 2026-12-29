export interface IdiomasPlugin {
  name: string;
  enforce: 'pre';
  transform(code: string, id: string): { code: string; map: null } | null;
}

export declare function idiomas(): IdiomasPlugin;
export default idiomas;
