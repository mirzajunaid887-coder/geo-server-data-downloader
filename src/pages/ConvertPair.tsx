import React from 'react';
import { useParams } from 'react-router-dom';
import { GISConverter } from './GISConverter';
import { NotFound } from './NotFound';
import { getConverterPair } from '../data/converterPairs';

export const ConvertPair: React.FC = () => {
  const { pair } = useParams();
  const p = getConverterPair(pair);
  if (!p) return <NotFound />;
  // key resets the converter state when moving between pairs
  return <GISConverter key={p.slug} pair={p} />;
};

export default ConvertPair;
