import tseslint from 'typescript-eslint';
import compat from 'eslint-plugin-compat';

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', 'sw.template.js', 'scripts/**', 'public/listen-worklet.js'] },
  ...tseslint.configs.recommended,
  compat.configs['flat/recommended'],
);
