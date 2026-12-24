# Makefile alternatif pour devkitPPC + WUT + libmocha (SimVer v0.11.4)
ifeq ($(strip $(DEVKITPRO)),)
$(error "Definissez DEVKITPRO dans votre environnement (ex: export DEVKITPRO=/opt/devkitpro)")
endif

include $(DEVKITPRO)/wut/share/wut_rules

TARGET      := fatloader_u
BUILD       := build
SOURCES     := src src/fs src/launcher src/ui
INCLUDES    := src $(WUT_ROOT)/usr/include $(WUT_ROOT)/include $(PORTLIBS)/include
LIBDIRS     := $(WUT_ROOT)/usr $(WUT_ROOT) $(PORTLIBS)
DEFINES     := -D__WIIU__ -D__WUT__ -D_FILE_OFFSET_BITS=64
CFLAGS      := -O2 -Wall -Wextra -Wshadow -MMD -MP $(MACHDEP) $(DEFINES) $(foreach dir,$(INCLUDES),-I$(dir))
CXXFLAGS    := $(CFLAGS) -std=c++20
LIBPATHS    := $(foreach dir,$(LIBDIRS),-L$(dir)/lib)
LIBS        := -lmocha -lwut -lm

CFILES      := $(foreach dir,$(SOURCES),$(wildcard $(dir)/*.c))
CPPFILES    := $(foreach dir,$(SOURCES),$(wildcard $(dir)/*.cpp))
OFILES      := $(patsubst %.cpp,$(BUILD)/%.o,$(CPPFILES)) $(patsubst %.c,$(BUILD)/%.o,$(CFILES))
DFILES      := $(OFILES:.o=.d)

ICON_FLAG   := $(if $(wildcard assets/icon.png),--icon=assets/icon.png,)

.PHONY: all clean

all: $(TARGET).wuhb

$(TARGET).wuhb: $(TARGET).rpx
	@wuhbtool $< $@ --name="FATLoader U" --short-name="FATLoader U" --author="FATLoader U" $(ICON_FLAG)

$(TARGET).rpx: $(TARGET).elf
	@elf2rpl $< $@

$(TARGET).elf: $(OFILES)
	@$(CXX) $(LDFLAGS) $(LIBPATHS) $(OFILES) $(LIBS) -o $@

$(BUILD)/%.o: %.cpp
	@mkdir -p $(dir $@)
	@$(CXX) $(CXXFLAGS) -c $< -o $@

$(BUILD)/%.o: %.c
	@mkdir -p $(dir $@)
	@$(CC) $(CFLAGS) -c $< -o $@

clean:
	rm -rf $(BUILD) $(TARGET).elf $(TARGET).rpx $(TARGET).wuhb

-include $(DFILES)
