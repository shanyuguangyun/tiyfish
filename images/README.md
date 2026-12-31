# 像素素材放置说明（星露谷风）

把像素图放进 `images/` 目录，文件名按下面规则命名，素材就位后会自动替换代码绘制。

## 目录与命名

```
images/
  character.png        # 角色（24x34 左右，朝右站立/行走帧）
  bamboo.png           # 竹林
  field.png            # 田地
  house.png            # 房子
  shop.png             # 商店
  water.png            # 水面
  grass.png            # 草地
  fish/
    crucian.png        # 鲫鱼
    carp.png           # 鲤鱼
    catfish.png        # 鲶鱼
    ...                # 以 FISH_TABLE 里的 id 命名
```

## 素材规范建议

- **像素风**：建议 16x16 或 32x32 像素，放大时保持整数倍；
- **透明背景**：PNG，物件带透明通道；
- **风格统一**：参考星露谷的暖土色系（配色已在 `js/core/Palette.js` 定义）；
- **鱼图**：朝左或朝右均可，代码里会镜像处理。

## 如何获取素材

1. **免费像素图集**：itch.io 搜索 "stardew valley style tileset / pixel fishing"，选可商用授权的（注意看 license）；
2. **付费图集**：Asset Store / 爱给网 / 千库网等，买授权后可商用；
3. **自己画**：Aseprite（像素画神器，几十块）或免费 Piskel。

## 注意

- 目前代码绘制兜底，**没有素材也能玩**，画面是统一像素田园风；
- 换素材后无需改代码，图片加载自动生效；
- 商业发布前务必确认素材**可商用授权**，避免侵权下架。
