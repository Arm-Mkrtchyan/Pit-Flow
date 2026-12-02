import { useState, type ClipboardEvent } from 'react';
import { Typography, theme } from 'antd';
import { t } from '../../shared/i18n/t';

/**
 * Paste target for the resource file contents, an alternative to uploading the file:
 * click it (it gets focus and is highlighted), then paste.
 */
export function ResourcePasteZone({ onText }: { onText: (text: string) => void }) {
  const { token } = theme.useToken();
  const [focused, setFocused] = useState(false);

  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    onText(e.clipboardData.getData('text/plain'));
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={t('resources.paste.label')}
      onPaste={onPaste}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{
        marginTop: token.marginSM,
        padding: token.paddingSM,
        borderRadius: token.borderRadiusLG,
        border: `1px dashed ${focused ? token.colorPrimary : token.colorBorder}`,
        background: focused ? token.colorPrimaryBg : 'transparent',
        boxShadow: focused ? `0 0 0 2px ${token.colorPrimaryBorder}` : 'none',
        cursor: 'pointer',
        outline: 'none',
        textAlign: 'center',
        transition: `all ${token.motionDurationMid}`,
      }}
    >
      <Typography.Text type={focused ? undefined : 'secondary'} strong={focused}>
        {focused ? t('resources.paste.ready') : t('resources.paste.hint')}
      </Typography.Text>
    </div>
  );
}
