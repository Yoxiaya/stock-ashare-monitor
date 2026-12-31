// 兼容现有导入。领域模块之间直接引用具体文件，避免通过此入口循环依赖。
export * from './domain/market';
export * from './domain/watchlist';
export * from './domain/group-trend';
export * from './domain/crossings';
export * from './domain/detail';
export * from './contracts/desktop';
