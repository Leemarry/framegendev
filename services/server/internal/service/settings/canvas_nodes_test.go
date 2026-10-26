package settings

import (
	"context"
	"reflect"
	"testing"
)

func newCanvasNodeService(t *testing.T) (*Settings, *memoryAppSettingStore) {
	t.Helper()
	store := &memoryAppSettingStore{values: map[string]string{}}
	return NewSettingsWithStores(&memoryAPIKeyStore{values: map[string]string{}}, nil, store), store
}

func TestCanvasNodeSettingsRoundTrip(t *testing.T) {
	service, _ := newCanvasNodeService(t)
	ctx := context.Background()

	initial, err := service.GetCanvasNodeSettings(ctx)
	if err != nil {
		t.Fatalf("GetCanvasNodeSettings returned error: %v", err)
	}
	if len(initial.Disabled) != 0 {
		t.Fatalf("disabled = %#v, want empty", initial.Disabled)
	}

	saved, err := service.SetCanvasNodeSettings(ctx, CanvasNodeSettings{
		Disabled: []string{" upscale ", "upscale", "", "mark"},
	})
	if err != nil {
		t.Fatalf("SetCanvasNodeSettings returned error: %v", err)
	}
	want := []string{"upscale", "mark"}
	if !reflect.DeepEqual(saved.Disabled, want) {
		t.Fatalf("saved disabled = %#v, want %#v", saved.Disabled, want)
	}

	reloaded, err := service.GetCanvasNodeSettings(ctx)
	if err != nil {
		t.Fatalf("GetCanvasNodeSettings returned error: %v", err)
	}
	if !reflect.DeepEqual(reloaded.Disabled, want) {
		t.Fatalf("reloaded disabled = %#v, want %#v", reloaded.Disabled, want)
	}
}

func TestCanvasNodeSettingsClearsKeyWhenNothingDisabled(t *testing.T) {
	service, store := newCanvasNodeService(t)
	ctx := context.Background()

	if _, err := service.SetCanvasNodeSettings(ctx, CanvasNodeSettings{Disabled: []string{"upscale"}}); err != nil {
		t.Fatalf("SetCanvasNodeSettings returned error: %v", err)
	}
	if _, ok := store.values[canvasNodeSettingsKey]; !ok {
		t.Fatal("expected canvas node settings to be stored")
	}

	cleared, err := service.SetCanvasNodeSettings(ctx, CanvasNodeSettings{})
	if err != nil {
		t.Fatalf("SetCanvasNodeSettings returned error: %v", err)
	}
	if len(cleared.Disabled) != 0 {
		t.Fatalf("cleared disabled = %#v, want empty", cleared.Disabled)
	}
	if _, ok := store.values[canvasNodeSettingsKey]; ok {
		t.Fatal("expected canvas node settings key to be removed")
	}
}

func TestCanvasNodeSettingsReportsCorruption(t *testing.T) {
	service, store := newCanvasNodeService(t)
	store.values[canvasNodeSettingsKey] = "{not json"

	// 存坏了必须报错：当成空会让用户关掉的能力悄悄复活。
	if _, err := service.GetCanvasNodeSettings(context.Background()); err == nil {
		t.Fatal("expected error for corrupted canvas node settings")
	}
}

func TestCanvasNodeSettingsRequiresStore(t *testing.T) {
	service := NewSettingsWithStores(&memoryAPIKeyStore{values: map[string]string{}}, nil, nil)
	if _, err := service.GetCanvasNodeSettings(context.Background()); err == nil {
		t.Fatal("expected ErrAppSettingStoreMissing")
	}
}
