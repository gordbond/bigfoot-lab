import tseslint from 'typescript-eslint';
import compat from 'eslint-plugin-compat';

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', 'sw.template.js', 'scripts/**'] },
  ...tseslint.configs.recommended,
  compat.configs['flat/recommended'],
);
