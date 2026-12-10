import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Text } from 'react-native';
import { OtaBanner, OtaProvider } from '../src';

describe('OtaProvider & OtaBanner', () => {
  const config = {
    serverUrl: 'https://ota.example.com',
    channel: 'production',
    appVersion: '1.0.0',
  };

  test('renders headless children without OtaBanner', async () => {
    let tree: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      tree = ReactTestRenderer.create(
        <OtaProvider config={config} checkOnMount={false}>
          <Text>Headless App</Text>
        </OtaProvider>,
      );
    });
    expect(tree!.toJSON()).toBeTruthy();
  });

  test('renders optional OtaBanner inside OtaProvider', async () => {
    let tree: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
      tree = ReactTestRenderer.create(
        <OtaProvider config={config} checkOnMount={false}>
          <Text>App With Banner</Text>
          <OtaBanner />
        </OtaProvider>,
      );
    });
    expect(tree!.toJSON()).toBeTruthy();
  });
});
