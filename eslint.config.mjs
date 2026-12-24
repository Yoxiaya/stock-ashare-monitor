import hooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default [
  { ignores: ['src/shared/data/**'] },
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': hooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-empty': 'error',
      'no-restricted-syntax': [
        'error',
        { selector: 'Program > ExportDefaultDeclaration', message: '业务代码使用命名导出。' },
        { selector: "CallExpression[callee.property.name='then']", message: '异步流程使用 async/await。' },
        {
          selector:
            "CallExpression[callee.property.name='catch'] > ArrowFunctionExpression[body.body.length=0]",
          message: '请处理错误并提供脱敏提示。',
        },
      ],
      'no-console': ['error', { allow: ['warn', 'error', 'info'] }],
      '@typescript-eslint/no-explicit-any': 'error',
      'max-depth': ['error', 5],
      'no-duplicate-imports': ['error', { allowSeparateTypeImports: true }],
    },
  },
  {
    files: ['src/renderer/features/chart/**/*.{ts,tsx}'],
    rules: { 'max-lines-per-function': ['error', 50] },
  },
];
